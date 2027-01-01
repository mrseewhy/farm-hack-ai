import { sql } from "drizzle-orm";
import { deleteStoredImage } from "@/lib/media";
import { db } from "./dal/db";

/**
 * Photo files still to be deleted from storage.
 *
 * A database trigger adds a file here in the same transaction that removes its
 * message_images row, however that happens: one chat, an old chat, or a whole
 * account. So a record is never gone while its file is forgotten. Storage is
 * only called after that transaction, and a file stays listed until storage
 * confirms it is gone.
 */
const AT_ONCE = 5;

/** List a file before it is uploaded, so one left behind by a crash is found an hour later. */
export async function expectPhoto(publicId: string) {
  await db.execute(sql`insert into photo_deletions (public_id, next_try_at) values (${publicId}, now() + interval '1 hour')`);
}

/** The upload never happened, or the photo now belongs to a message. */
export async function keepPhoto(publicId: string, tx: Pick<typeof db, "execute"> = db) {
  await tx.execute(sql`delete from photo_deletions where public_id = ${publicId}`);
}

/**
 * Delete files that are due, or the given ones now. Each claim moves the next
 * try later, so two runs cannot work on one file and a stopped run is retried.
 * Waits grow from one hour to a day, and it never gives up.
 */
export async function clearPhotos({ ids, until = Date.now() + 20_000 }: { ids?: string[]; until?: number } = {}) {
  const result = { removed: 0, failed: 0 };
  if (ids && !ids.length) return result;
  let left = ids;
  while (Date.now() < until && left?.length !== 0) {
    const batch: string[] | undefined = left?.slice(0, AT_ONCE);
    left = left?.slice(AT_ONCE);
    const { rows } = await db.execute<{ id: string }>(sql`
      update photo_deletions set attempts = attempts + 1, next_try_at = now() + least(attempts + 1, 24) * interval '1 hour'
      where public_id in (
        select public_id from photo_deletions p
        where ${batch ? sql`public_id in (${sql.join(batch.map((id) => sql`${id}`), sql`, `)})` : sql`next_try_at <= now()`}
          and not exists (select 1 from message_images i where i.cloudinary_public_id = p.public_id)
        order by next_try_at limit ${AT_ONCE} for update skip locked)
      returning public_id as id`);
    if (!rows.length && !batch) break;
    await Promise.all(rows.map(async ({ id }) => {
      try {
        await deleteStoredImage(id);
        await db.execute(sql`delete from photo_deletions where public_id = ${id}`);
        result.removed += 1;
      } catch {
        result.failed += 1;
        console.error("A photo file could not be deleted yet. It will be tried again.");
      }
    }));
  }
  return result;
}

/** Files that storage has refused or not confirmed at least once. */
export async function photosWaiting() {
  const { rows: [row] } = await db.execute<{ count: number; hours: number | null }>(sql`
    select count(*)::int as count, floor(extract(epoch from now() - min(created_at)) / 3600)::int as hours
    from photo_deletions where attempts > 0`);
  return row;
}
