import { and, eq, sql } from "drizzle-orm";
import { db, conversations } from "@/lib/data/dal";
import { logDeletion } from "@/lib/data/deletion-log";
import { clearPhotos } from "@/lib/data/photo-deletion";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Delete one chat with its photos, answers and any case. Internal only: `owner`
 * must come from a session or a guest receipt, or from a staff check. `record`
 * runs in the same transaction, once the chat is really gone.
 *
 * The chat and access to its photos end here at once. A file that storage cannot
 * remove yet stays on the list in `lib/data/photo-deletion.ts` until it is gone.
 */
export async function deleteChat(owner: string, id: number, record?: (tx: Tx) => Promise<unknown>): Promise<void> {
  const photos = await db.transaction(async (tx) => {
    const own = and(eq(conversations.id, id), eq(conversations.userId, owner));
    // Waits for a photo or question that is being saved, so nothing is missed.
    const [chat] = await tx.select({ id: conversations.id }).from(conversations).where(own).for("update");
    if (!chat) return [];
    const { rows } = await tx.execute<{ id: string }>(sql`
      select i.cloudinary_public_id as id from message_images i join messages m on m.id = i.message_id where m.conversation_id = ${id}`);
    await tx.delete(conversations).where(own);
    await logDeletion(tx, "chat", String(id));
    await record?.(tx);
    return rows.map((row) => row.id);
  });
  await clearPhotos({ ids: photos }).catch(() => console.error("Photo files will be deleted by the hourly job."));
}
