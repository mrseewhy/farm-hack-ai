"use server";

import { recordActivity } from "@/lib/data/activity";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { db, conversations, messages, messageImages } from "@/lib/data/dal";
import { loadConversation } from "@/lib/data/load-conversation";
import { hasAccepted } from "@/lib/data/consents";
import { savePrompt } from "@/lib/data/prompt";
import { answersPaused } from "@/lib/data/answer-pause";
import { sql, eq, desc, and } from "drizzle-orm";
import {
  createMessageSchema,
  conversationListSchema,
  type CreateMessageInput,
  type ConversationListInput,
} from "@/lib/data/validation";
import { UsageUnavailable } from "@/lib/assessment-usage";
import { parseInput } from "@/lib/errors";
import { deleteStoredImage } from "@/lib/media";
import {
  executeAssessment,
  type AssessmentRunResult,
} from "@/lib/assessment-service";

/**
 * Get the authenticated user from the session.
 * Redirects to /login if no session exists.
 */
async function getCurrentUser() {
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session?.user) {
    redirect("/login");
  }
  return session.user;
}

/**
 * List the authenticated user's conversations, most recent first.
 */
export async function getConversations(
  input: Partial<ConversationListInput> = {}
) {
  const validated = parseInput(
    conversationListSchema,
    input,
    "Could not load your conversations. Please try again."
  );
  const user = await getCurrentUser();

  return db
    .select()
    .from(conversations)
    .where(eq(conversations.userId, user.id))
    .orderBy(desc(conversations.updatedAt))
    .limit(validated.limit)
    .offset(validated.offset);
}

/**
 * Load a conversation by ID, including its messages and images.
 * Only returns the conversation if it belongs to the authenticated user.
 */
export async function getConversation(conversationId: number) {
  const user = await getCurrentUser();

  return loadConversation(user.id, conversationId);
}

/**
 * Create a new message in a conversation.
 * Only the conversation owner can create messages.
 */
export async function createMessage(input: CreateMessageInput) {
  const validated = parseInput(
    createMessageSchema,
    input,
    "Could not save your message. Please try again."
  );
  const user = await getCurrentUser();

  try {
    return await db.transaction(async tx => {
      if (!await hasAccepted(tx, user.id)) return { policy: true } as const;
      // Refuse before saving, so a pause never uses up a daily question.
      if (await answersPaused(tx)) return { paused: true } as const;
      const result = await savePrompt(tx, user.id, validated);
      await recordActivity(tx, user.id, "question", result.message.id);
      return result;
    });
  } catch (error) {
    if (error instanceof UsageUnavailable) return { limited: true } as const;
    throw error;
  }
}

/**
 * Delete a conversation and all its messages, images, and assessments.
 * Only the conversation owner can delete it.
 * Stored media is deleted before DB records.
 */
export async function deleteConversation(conversationId: number) {
  const user = await getCurrentUser();

  // Verify ownership
  const conversation = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(
      and(eq(conversations.id, conversationId), eq(conversations.userId, user.id))
    )
    .limit(1);

  if (conversation.length === 0) {
    throw new Error("Conversation not found or access denied");
  }

  // Fetch all stored public_ids for images in this conversation
  const images = await db
    .select({ cloudinaryPublicId: messageImages.cloudinaryPublicId })
    .from(messageImages)
    .innerJoin(messages, eq(messageImages.messageId, messages.id))
    .where(eq(messages.conversationId, conversationId));

  // Delete stored media
  for (const img of images) {
    try {
      await deleteStoredImage(img.cloudinaryPublicId);
    } catch {
      // Preserve the IDs for a later attempt. Both storage backends treat
      // already-deleted files as success, including partially deleted batches.
      return { success: false, conversationId };
    }
  }

  // Delete DB records (cascade handles messages, images, assessments, jobs)
  await db.transaction(async tx => {
    const [deleted] = await tx.delete(conversations)
      .where(and(eq(conversations.id, conversationId), eq(conversations.userId, user.id)))
      .returning({ id: conversations.id });
    if (deleted) await recordActivity(tx, user.id, "chat_removed", deleted.id);
  });

  return { success: true, conversationId };
}

/**
 * Run AI crop health assessment for a user message and save the result.
 * Only the conversation owner can trigger an assessment.
 *
 * The evidence sent to the AI is derived server-side from the stored message
 * and its attached images. The caller supplies only conversationId and
 * messageId; symptoms and image URLs are never trusted from the client.
 *
 * If every configured model fails, the assessment is queued for the protected
 * retry worker instead of being lost.
 */
export async function runAssessment(input: {
  conversationId: number;
  messageId: number;
  language: string;
}): Promise<AssessmentRunResult | { unavailable: string }> {
  const user = await getCurrentUser();
  try {
    return await executeAssessment({
      userId: user.id,
      conversationId: input.conversationId,
      messageId: input.messageId,
      language: input.language,
      manual: true,
    });
  } catch (error) {
    if (error instanceof UsageUnavailable) return { unavailable: error.message };
    throw error;
  }
}

/**
 * Delete a single message. Only the conversation owner can delete it.
 * Used to roll back a user message when its photo upload fails so the farmer
 * can retry the attachment without leaving a duplicate text-only message.
 */
export async function deleteMessage(input: {
  messageId: number;
  conversationId: number;
}) {
  const user = await getCurrentUser();

  const message = await db
    .select({ id: messages.id, conversationId: messages.conversationId })
    .from(messages)
    .where(eq(messages.id, input.messageId))
    .limit(1);

  if (message.length === 0) {
    throw new Error("Message not found");
  }

  if (message[0].conversationId !== input.conversationId) {
    throw new Error("Message does not belong to this conversation");
  }

  // Lock the parent through the empty-chat check so a concurrent send
  // cannot be cascaded away while a failed attachment is rolled back.
  return db.transaction(async (tx) => {
    const [owned] = await tx.select({ id: conversations.id }).from(conversations)
      .where(and(eq(conversations.id, input.conversationId), eq(conversations.userId, user.id)))
      .for("update");
    if (!owned) throw new Error("Access denied to conversation");
    // A failed attachment can release only a slot that never reached the model.
    // Roll back the release if a concurrent upload or assessment won.
    const unused = await tx.execute(sql`
      delete from assessment_usage where message_id = ${input.messageId}
        and user_id = ${user.id} and attempted_at is null and lease_until is null
        and exists (select 1 from messages where id = ${input.messageId} and conversation_id = ${owned.id})
        and not exists (select 1 from message_images where message_id = ${input.messageId})
    `);
    const [removed] = await tx.delete(messages).where(and(
      eq(messages.id, input.messageId),
      eq(messages.conversationId, owned.id),
      eq(messages.role, "user"),
      sql`not exists (select 1 from message_images where message_id = messages.id)`,
      sql`not exists (select 1 from assessments where message_id = messages.id)`,
      sql`not exists (select 1 from assessment_jobs where message_id = messages.id)`,
      sql`not exists (select 1 from assessment_usage where message_id = messages.id)`
    )).returning({ id: messages.id });
    if (!removed && unused.rowCount) throw new Error("Message already in use");
    if (!removed) return { success: false, removedConversation: false };
    // A rejected attachment rolls back the pending question too.
    await tx.execute(sql`delete from activity_events where user_id = ${user.id}
      and action = 'question' and target_id = ${input.messageId}`);
    const [empty] = await tx.delete(conversations).where(and(
      eq(conversations.id, owned.id),
      sql`not exists (select 1 from messages where conversation_id = conversations.id)`
    )).returning({ id: conversations.id });
    return { success: true, removedConversation: !!empty };
  });
}
