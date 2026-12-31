import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import { db, conversations, messageImages, messages } from "@/lib/data/dal";
import { readCases, reviewerCase } from "@/lib/data/review-cases";
import { isReviewer, isTeam, teamReady } from "@/lib/roles";

/** What a reviewer may read in a chat: up to the last answer that is theirs. */
export const upToAssigned = (own: number[]): SQL => sql`${messages.id} <= (
  select max(greatest(a.message_id, a.assistant_message_id)) from assessments a where ${inArray(sql`a.id`, own)})`;

export type PhotoViewer = {
  user?: { id: string; role?: string | null; twoFactorEnabled?: boolean | null } | null;
  /** The chat a guest's receipt still opens. */
  guest?: { owner: string; id: number } | null;
};

/**
 * The stored photo, if this person may see it right now. The same rules as the
 * chat and review pages, checked on every view, so access ends when a case
 * moves, a guest chat expires or a photo is deleted.
 */
export async function findPhoto({ user, guest }: PhotoViewer, id: number) {
  const [photo] = await db
    .select({
      publicId: messageImages.cloudinaryPublicId, publicUrl: messageImages.secureUrl,
      messageId: messages.id, conversationId: conversations.id, owner: conversations.userId,
    })
    .from(messageImages)
    .innerJoin(messages, eq(messages.id, messageImages.messageId))
    .innerJoin(conversations, eq(conversations.id, messages.conversationId))
    .where(eq(messageImages.id, id)).limit(1);
  if (!photo) return null;
  const file = { publicId: photo.publicId, publicUrl: photo.publicUrl };

  if (user && isTeam(user.role)) {
    if (!teamReady(user)) return null;
    if (!isReviewer(user.role)) return file;
    const own = (await readCases(sql`c.conversation_id = ${photo.conversationId} and ${reviewerCase(user.id)}`)).map((row) => row.id);
    if (!own.length) return null;
    const [allowed] = await db.select({ id: messages.id }).from(messages)
      .where(and(eq(messages.id, photo.messageId), upToAssigned(own))).limit(1);
    return allowed ? file : null;
  }
  if (user) return photo.owner === user.id ? file : null;
  return guest && photo.owner === guest.owner && photo.conversationId === guest.id ? file : null;
}
