import { and, eq } from "drizzle-orm";
import { db, conversations, messageImages, messages } from "@/lib/data/dal";
import { deleteStoredImage } from "@/lib/media";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Delete one chat with its photos, answers and any case. Internal only: `owner`
 * must come from a session or a guest receipt, or from a staff check. `record`
 * runs in the same transaction, once the chat is really gone.
 */
export async function deleteChat(owner: string, id: number, record?: (tx: Tx) => Promise<unknown>): Promise<boolean> {
  const photos = await db.select({ publicId: messageImages.cloudinaryPublicId }).from(messageImages)
    .innerJoin(messages, eq(messages.id, messageImages.messageId))
    .innerJoin(conversations, eq(conversations.id, messages.conversationId))
    .where(and(eq(conversations.id, id), eq(conversations.userId, owner)));
  for (const { publicId } of photos) {
    try {
      await deleteStoredImage(publicId);
    } catch {
      // Keep the chat so it can be tried again. Both storage backends treat a
      // file that is already gone as deleted.
      return false;
    }
  }
  await db.transaction(async (tx) => {
    const [deleted] = await tx.delete(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.userId, owner))).returning({ id: conversations.id });
    if (deleted) await record?.(tx);
  });
  return true;
}
