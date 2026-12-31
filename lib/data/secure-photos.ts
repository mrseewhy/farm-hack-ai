import { and, asc, count, eq, gt, isNotNull } from "drizzle-orm";
import { db, messageImages } from "@/lib/data/dal";
import { deleteStoredImage, readStoredPhoto, storeCropImage } from "@/lib/media";

export const openPhotoCount = async () =>
  (await db.select({ n: count() }).from(messageImages).where(isNotNull(messageImages.secureUrl)))[0].n;

/**
 * Replace each openly stored photo with a clean private copy, then delete the
 * open one. A photo that fails is left as it was, so this can be run again.
 */
export async function securePhotos() {
  const result = { secured: 0, failed: [] as number[] };
  for (let last = 0; ;) {
    const [row] = await db.select().from(messageImages)
      .where(and(isNotNull(messageImages.secureUrl), gt(messageImages.id, last))).orderBy(asc(messageImages.id)).limit(1);
    if (!row) return result;
    last = row.id;
    let copy: string | null = null;
    try {
      const id = copy = await storeCropImage(await readStoredPhoto({ publicId: row.cloudinaryPublicId, publicUrl: row.secureUrl }));
      const moved = await db.transaction(async (tx) => {
        const changed = await tx.update(messageImages).set({ cloudinaryPublicId: id, secureUrl: null })
          .where(and(eq(messageImages.id, row.id), eq(messageImages.cloudinaryPublicId, row.cloudinaryPublicId)))
          .returning({ id: messageImages.id });
        // Undone together with the change above if the open copy cannot be deleted.
        if (changed.length) await deleteStoredImage(row.cloudinaryPublicId);
        return changed.length > 0;
      });
      copy = null;
      // The farmer deleted the chat meanwhile, so the new copy must go too.
      if (moved) result.secured += 1; else await deleteStoredImage(id);
    } catch {
      result.failed.push(row.id);
      if (copy) await deleteStoredImage(copy).catch(() => console.error("Unused private copy could not be deleted:", copy));
    }
  }
}
