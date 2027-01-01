import { db, conversations, messages, messageImages, assessments, assessmentJobs } from "@/lib/data/dal";
import { answerBasis } from "@/lib/answer-basis";
import { approved, correction, noticeId, noticePublicId, noticeRead, permission, hiddenReply, withdrawn, redactReply } from "@/lib/review-policy";
import { isUrgent } from "@/lib/intake";
import { chatVersion } from "@/lib/data/chat-history";
import { followUpReminderHours, reminderCutoff } from "@/lib/reminders";
import { retryStatus } from "@/lib/data/retry-status";
import { getTableColumns, sql, eq, and, inArray } from "drizzle-orm";

// Internal only. The caller must derive the owner from the session or guest receipt,
// and send the result through publicChat before it reaches a browser.
export async function loadConversation(ownerId: string, conversationId: number) {
  // Read first. A change made while the rest loads is then picked up by the next check.
  const version = await chatVersion(ownerId, conversationId);
  const conversation = await db
    .select()
    .from(conversations)
    .where(
      and(eq(conversations.id, conversationId), eq(conversations.userId, ownerId))
    )
    .limit(1);

  if (conversation.length === 0) {
    return null;
  }

  const conversationMessages = await db
    .select({
      ...getTableColumns(messages),
      withdrawn: hiddenReply,
      correction,
      noticeId,
      noticePublicId,
      noticeRead,
      permission,
      feedbackSubmitted: sql<boolean>`exists (
        select 1 from follow_ups f where f.message_id = messages.id
          and f.conversation_id = messages.conversation_id
      )`,
      // How the crop did: asked once the last answer in the chat is old enough. Null for anything else.
      cropCheck: sql<"due" | "done" | null>`(
        select case when k.assessment_id is not null then 'done'
          when a.id = (select max(n.id) from assessments n where n.conversation_id = a.conversation_id) and a.created_at <= ${reminderCutoff(new Date(), followUpReminderHours()).toISOString()}::timestamptz at time zone 'UTC' then 'due' end
        from assessments a left join crop_checks k on k.assessment_id = a.id where a.assistant_message_id = messages.id limit 1
      )`,
      // Null when the message is not an answer that can be reported.
      reported: sql<boolean | null>`(
        select exists (select 1 from answer_reports p where p.assessment_id = a.id and p.source = 'report')
        from assessments a where a.assistant_message_id = messages.id limit 1
      )`,
      jobStatus: sql<string | null>`case
        when messages.role <> 'user' then null
        when messages.awaiting_photo and messages.created_at > now() - interval '2 minutes' then 'uploading'
        when messages.awaiting_photo then 'photo'
        when exists (select 1 from assessments where message_id = messages.id) then 'succeeded'
        when exists (select 1 from assessment_usage u where u.message_id = messages.id and u.lease_until >= now()) then 'running'
        else coalesce(assessment_jobs.status, 'failed') end`,
    })
    .from(messages)
    .leftJoin(assessmentJobs, eq(assessmentJobs.messageId, messages.id))
    .where(eq(messages.conversationId, conversationId))
    .orderBy(messages.createdAt, messages.id);

  // One batched image query instead of one query per message (N+1).
  const imagesByMessage = new Map<
    number,
    Array<{ id: number; publicId: string }>
  >();
  if (conversationMessages.length > 0) {
    const imageRows = await db
      .select({ id: messageImages.id, publicId: messageImages.publicId, messageId: messageImages.messageId })
      .from(messageImages)
      .where(
        inArray(
          messageImages.messageId,
          conversationMessages.map((message) => message.id)
        )
      )
      .orderBy(messageImages.createdAt);

    for (const image of imageRows) {
      const list = imagesByMessage.get(image.messageId) ?? [];
      list.push({ id: image.id, publicId: image.publicId });
      imagesByMessage.set(image.messageId, list);
    }
  }

  const retries = await retryStatus(conversationId);
  const messagesWithImages = conversationMessages.map((message) => ({
    ...redactReply(message),
    images: imagesByMessage.get(message.id) ?? [],
    retry: retries.get(message.id) ?? null,
  }));

  const assessmentsList = await db
    .select({ ...getTableColumns(assessments), approved })
    .from(assessments)
    .where(and(eq(assessments.conversationId, conversationId), sql`not ${withdrawn}`))
    .orderBy(assessments.createdAt);

  const linked = new Map(assessmentsList.map(row => [row.assistantMessageId, row]));
  const legacy = new Map(assessmentsList.filter(row => row.assistantMessageId == null).map(row => [row.messageId, row]));
  const hydrated = messagesWithImages.map((message, index) => {
    if (message.role !== "assistant" || message.withdrawn) return message;
    const row = linked.get(message.id) ?? legacy.get(messagesWithImages[index - 1]?.id);
    if (!row) return message;
    try {
      const assessment = JSON.parse(row.structuredResult);
      return { ...message, assessment: {
        ...assessment, basis: answerBasis(assessment, row.details, row.approved),
        urgent: isUrgent(assessment.whenToSeekHelp ?? "", row.spreading),
      } };
    } catch {
      return message;
    }
  });

  return {
    ...conversation[0],
    version,
    messages: hydrated,
  };
}
