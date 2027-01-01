import { and, eq, sql } from "drizzle-orm";
import { db } from "@/lib/data/dal/db";
import { assessmentUsage, conversations, messages } from "@/lib/data/dal/schema";
import { dailyAssessmentLimit } from "@/lib/rate-limit";
import { ASSESSMENT_JOB_MAX_ATTEMPTS, HANDOVER_MINUTES } from "@/lib/jobs";
import { UsageUnavailable } from "@/lib/assessment-usage";
import type { CreateMessageInput } from "@/lib/data/validation/chat";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function conversationTitle(content: string) {
  // The first line. An answer to the optional question is added below it.
  const text = content.trim().split("\n")[0].trim().replace(/\s+/g, " ");
  const characters = Array.from(text);
  if (characters.length <= 64) return text || "Crop photo";
  const prefix = characters.slice(0, 63).join("");
  return (prefix.replace(/\s+\S*$/, "") || prefix) + "…";
}

/**
 * Queue a question that is ready to answer, in the transaction that made it
 * ready. If the browser disappears before asking for the answer, the worker
 * still gives one.
 */
export async function queueQuestion(tx: Transaction, messageId: number) {
  await tx.execute(sql`
    insert into assessment_jobs (conversation_id, message_id, user_id, language, max_attempts, available_at)
    select m.conversation_id, m.id, c.user_id, m.language, ${ASSESSMENT_JOB_MAX_ATTEMPTS}, now() + make_interval(mins => ${HANDOVER_MINUTES})
    from messages m join conversations c on c.id = m.conversation_id where m.id = ${messageId}
    on conflict (message_id) do nothing`);
  await tx.execute(sql`update question_metrics set ready_at = now() where message_id = ${messageId} and ready_at is null`);
}

/**
 * Lock the chat before changing a question that waits for its photo. The photo
 * arriving, going on without it and taking it back all start here, so two at
 * once wait for each other instead of blocking each other.
 */
export async function lockChat(tx: Transaction, conversationId: number) {
  const [chat] = await tx.select({ owner: conversations.userId }).from(conversations)
    .where(eq(conversations.id, conversationId)).for("update");
  return chat?.owner;
}

/**
 * Remove a question whose photo never arrived, and give back its place in the
 * daily limit. Anything already queued or sent to the AI is left alone.
 */
export async function removeUnsent(tx: Transaction, userId: string, conversationId: number, messageId: number) {
  // The lock also covers the empty check, so a send in another tab is not lost with it.
  if (await lockChat(tx, conversationId) !== userId) throw new Error("Access denied to conversation");
  const { rows: [metric] } = await tx.execute<{ id: string }>(sql`select id from question_metrics where message_id = ${messageId}`);
  const [removed] = await tx.delete(messages).where(and(
    eq(messages.id, messageId), eq(messages.conversationId, conversationId), eq(messages.awaitingPhoto, true),
  )).returning({ id: messages.id });
  if (!removed) return { success: false, removedConversation: false };
  await tx.delete(assessmentUsage).where(eq(assessmentUsage.messageId, messageId));
  // Never asked, so never counted. Its link went with the message above.
  await tx.execute(sql`delete from question_metrics where id = ${metric?.id ?? null}`);
  await tx.execute(sql`delete from activity_events where user_id = ${userId} and action = 'question' and target_id = ${messageId}`);
  const [empty] = await tx.delete(conversations).where(and(
    eq(conversations.id, conversationId),
    sql`not exists (select 1 from messages where conversation_id = conversations.id)`,
  )).returning({ id: conversations.id });
  return { success: true, removedConversation: !!empty };
}

/** The farmer chose to go on without the photo. False when it has arrived after all. */
export async function continueWithoutPhoto(tx: Transaction, userId: string, conversationId: number, messageId: number) {
  if (await lockChat(tx, conversationId) !== userId) return false;
  const { rowCount } = await tx.execute(sql`
    update messages set awaiting_photo = false where id = ${messageId}
      and conversation_id = ${conversationId} and awaiting_photo and btrim(content) <> ''`);
  if (rowCount) await queueQuestion(tx, messageId);
  return Boolean(rowCount);
}

// Charge the distinct prompt before storing its text, in the same transaction.
// reserveUsage uses the same lock and slot when analysis starts or retries.
export async function savePrompt(tx: Transaction, userId: string, input: CreateMessageInput) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${userId}, 0))`);
  if (input.submissionId) {
    // Sent before, and the reply was lost. Nothing is saved or charged again.
    const [sent] = await tx.select({ message: messages, conversation: conversations }).from(messages)
      .innerJoin(conversations, eq(conversations.id, messages.conversationId))
      .where(and(eq(messages.submissionId, input.submissionId), eq(conversations.userId, userId)));
    if (sent) return { ...sent, repeated: true };
  }
  const [usage] = await tx.select({ count: sql<number>`count(*)::int` })
    .from(assessmentUsage)
    .where(and(eq(assessmentUsage.userId, userId),
      sql`${assessmentUsage.createdAt} > now() - interval '24 hours'`));
  if (usage.count >= dailyAssessmentLimit()) throw new UsageUnavailable("limited");

  const { content, language, conversationId, crop, submissionId, awaitingPhoto } = input;
  const [conversation] = conversationId
    ? await tx.update(conversations).set({ crop, updatedAt: new Date() })
        .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId)))
        .returning()
    : await tx.insert(conversations).values({
        userId, crop, language, title: conversationTitle(content),
      }).returning();
  if (!conversation) throw new Error("Conversation not found or access denied");

  const [message] = await tx.insert(messages).values({
    conversationId: conversation.id, role: "user", status: "sent", content, language, crop, submissionId, awaitingPhoto,
  }).returning();
  await tx.insert(assessmentUsage).values({ userId, messageId: message.id });
  // Mark the person's first question, so that coming back can be counted without keeping who they are.
  await tx.execute(sql`update question_metrics q set next_at = coalesce(next_at, now()),
      returned_at = case when returned_at is null and asked_at < now() - interval '1 day' then now() else returned_at end
    from messages m join conversations c on c.id = m.conversation_id where q.first and q.message_id = m.id and c.user_id = ${userId}`);
  const guest = userId.startsWith("guest:");
  await tx.execute(sql`insert into question_metrics (message_id, channel, language, first) values (${message.id}, ${guest ? "guest" : "account"}, ${language},
    not exists (select 1 from messages m join conversations c on c.id = m.conversation_id where c.user_id = ${userId} and m.role = 'user' and m.id <> ${message.id}))`);
  if (!awaitingPhoto) await queueQuestion(tx, message.id);
  return { message, conversation, repeated: false };
}
