"use server";

import { recordActivity } from "@/lib/data/activity";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { db } from "@/lib/data/dal";
import { ownChat, ownMessage, publicChat } from "@/lib/data/public-chat";
import { loadConversation } from "@/lib/data/load-conversation";
import { hasAccepted } from "@/lib/data/consents";
import { continueWithoutPhoto, removeUnsent, savePrompt } from "@/lib/data/prompt";
import { answersPaused } from "@/lib/data/answer-pause";
import {
  sendMessageSchema,
  type SendMessageInput,
} from "@/lib/data/validation";
import { UsageUnavailable } from "@/lib/assessment-usage";
import { parseInput } from "@/lib/errors";
import { deleteChat } from "@/lib/data/delete-chat";
import { executeAssessment } from "@/lib/assessment-service";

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
 * Load a conversation by ID, including its messages and images.
 * Only returns the conversation if it belongs to the authenticated user.
 */
export async function getConversation(chat: string) {
  const user = await getCurrentUser();
  const id = await ownChat(user.id, chat);
  const loaded = id && await loadConversation(user.id, id);
  return loaded ? publicChat(loaded) : null;
}

/**
 * Create a new message in a conversation.
 * Only the conversation owner can create messages.
 */
export async function createMessage(input: SendMessageInput) {
  const validated = parseInput(
    sendMessageSchema,
    input,
    "Could not save your message. Please try again."
  );
  const user = await getCurrentUser();
  const conversationId = validated.conversationId && await ownChat(user.id, validated.conversationId);
  if (validated.conversationId && !conversationId) throw new Error("Conversation not found or access denied");

  try {
    return await db.transaction(async tx => {
      if (!await hasAccepted(tx, user.id)) return { policy: true } as const;
      // Refuse before saving, so a pause never uses up a daily question.
      if (await answersPaused(tx)) return { paused: true } as const;
      const result = await savePrompt(tx, user.id, { ...validated, conversationId: conversationId || null });
      if (!result.repeated) await recordActivity(tx, user.id, "question", result.message.id);
      const { message, conversation } = result;
      return {
        message: { id: message.publicId, awaitingPhoto: message.awaitingPhoto },
        conversation: { id: conversation.publicId, title: conversation.title, crop: conversation.crop },
      };
    });
  } catch (error) {
    if (error instanceof UsageUnavailable) return { limited: true } as const;
    throw error;
  }
}

/**
 * Delete a conversation and all its messages, images, and assessments.
 * Only the conversation owner can delete it.
 * Photo files are listed in the same step and then deleted from storage.
 */
export async function deleteConversation(chat: string) {
  const user = await getCurrentUser();
  const id = await ownChat(user.id, chat);
  if (!id) throw new Error("Conversation not found or access denied");
  await deleteChat(user.id, id, (tx) => recordActivity(tx, user.id, "chat_removed", id));
}

/**
 * Run AI crop health assessment for a user message and save the result.
 * Only the conversation owner can trigger an assessment.
 *
 * The evidence sent to the AI is derived server-side from the stored message
 * and its attached images. The caller supplies only the message; symptoms and
 * image URLs are never trusted from the client.
 *
 * If every configured model fails, the assessment is queued for the protected
 * retry worker instead of being lost.
 */
export async function runAssessment(message: string): Promise<{ queued: boolean } | { unavailable: string }> {
  const user = await getCurrentUser();
  const own = await ownMessage(user.id, message);
  if (!own) throw new Error("Message not found");
  try {
    const result = await executeAssessment({ userId: user.id, ...own, language: "English", manual: true });
    return { queued: result.queued === true };
  } catch (error) {
    if (error instanceof UsageUnavailable) return { unavailable: error.message };
    throw error;
  }
}

/**
 * Take back a question whose photo did not arrive. `success` is false when the
 * photo is there after all and only the reply was lost.
 */
export async function deleteMessage(message: string) {
  const user = await getCurrentUser();
  const own = await ownMessage(user.id, message);
  if (!own) throw new Error("Message not found");
  return db.transaction((tx) => removeUnsent(tx, user.id, own.conversationId, own.messageId));
}

/** Ask a question whose photo did not arrive without it. */
export async function sendWithoutPhoto(message: string) {
  const user = await getCurrentUser();
  const own = await ownMessage(user.id, message);
  if (own) await db.transaction((tx) => continueWithoutPhoto(tx, user.id, own.conversationId, own.messageId));
}
