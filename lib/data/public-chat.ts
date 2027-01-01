import { sql } from "drizzle-orm";
import { isPublicId, readReference } from "@/lib/public-id";
import { db } from "./dal/db";
import type { loadConversation } from "./load-conversation";

// From a public id to the row number the server uses. `owner` must come from
// the session or guest receipt. Someone else's id looks the same as no id.

export async function ownChat(owner: string, chat: unknown): Promise<number | null> {
  if (!isPublicId(chat)) return null;
  const { rows: [row] } = await db.execute<{ id: number }>(sql`select id from conversations where public_id = ${chat} and user_id = ${owner}`);
  return row?.id ?? null;
}

export async function ownMessage(owner: string, message: unknown): Promise<{ messageId: number; conversationId: number } | null> {
  if (!isPublicId(message)) return null;
  const { rows: [row] } = await db.execute<{ messageId: number; conversationId: number }>(sql`
    select m.id as "messageId", m.conversation_id as "conversationId" from messages m join conversations c on c.id = m.conversation_id
    where m.public_id = ${message} and c.user_id = ${owner}`);
  return row ?? null;
}

/** Only names the photo. `findPhoto` decides who may open it. */
export async function photoNumber(photo: string): Promise<number | null> {
  if (!isPublicId(photo)) return null;
  const { rows: [row] } = await db.execute<{ id: number }>(sql`select id from message_images where public_id = ${photo}`);
  return row?.id ?? null;
}

/** For staff pages, which check access themselves. Takes a link's id, or a reference a guest reads out. */
export async function findChat(text: string): Promise<number | null> {
  const code = readReference(text);
  if (!code && !isPublicId(text)) return null;
  // The start of a uuid is a range, so a reference also uses the index.
  const { rows } = await db.execute<{ id: number }>(code
    ? sql`select id from conversations where public_id between ${code + "-0000-0000-0000-000000000000"}::uuid and ${code + "-ffff-ffff-ffff-ffffffffffff"}::uuid limit 2`
    : sql`select id from conversations where public_id = ${text}`);
  return rows.length === 1 ? rows[0].id : null;
}

type Loaded = NonNullable<Awaited<ReturnType<typeof loadConversation>>>;

/** What a farmer's or guest's browser receives. Named field by field, so a new column is private until it is added here. */
export function publicChat(chat: Loaded) {
  return {
    id: chat.publicId, title: chat.title, crop: chat.crop, language: chat.language,
    createdAt: chat.createdAt, updatedAt: chat.updatedAt, version: chat.version,
    messages: chat.messages.map((message) => ({
      id: message.publicId,
      role: message.role, content: message.content, crop: message.crop, language: message.language,
      status: message.status, createdAt: message.createdAt,
      images: message.images.map((image) => ({ id: image.publicId })),
      withdrawn: message.withdrawn, correction: message.correction,
      noticeId: message.noticePublicId, noticeRead: message.noticeRead,
      permission: message.permission, feedbackSubmitted: message.feedbackSubmitted, cropCheck: message.cropCheck, reported: message.reported,
      jobStatus: message.jobStatus, retry: message.retry,
      ...("assessment" in message ? { assessment: message.assessment } : {}),
    })),
  };
}
export type PublicChat = ReturnType<typeof publicChat>;
