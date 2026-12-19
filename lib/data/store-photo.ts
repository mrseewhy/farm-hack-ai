import { recordActivity } from "@/lib/data/activity";
import { db, messageImages } from "@/lib/data/dal";
import { looksLikeImage } from "@/lib/image";
import { deleteStoredImage, storeCropImage } from "@/lib/media";

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
const ALLOWED_TYPES = ["image/jpeg", "image/jpg", "image/png", "image/webp"];

// Both callers establish message ownership before calling this internal helper.
export async function storePhoto(file: File, conversationId: number, messageId: number, owner?: string) {
  if (!ALLOWED_TYPES.includes(file.type) || file.size > MAX_FILE_SIZE) {
    return { error: "Invalid crop photo" };
  }
  // Upload to Cloudinary
  try {
    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    // The browser-supplied MIME type is only a hint. Check the file signature
    // so a renamed non-image cannot be uploaded to Cloudinary.
    if (!looksLikeImage(buffer)) {
      return { error: "File is not a valid JPEG, PNG, or WebP image." };
    }

    const uploadResult = await storeCropImage(buffer, file.type);

    // Bind the verified upload to the message. Ownership was already checked
    // above, so no remote file is left behind by a failed access check.
    let imageId: number | null = null;
    try {
      imageId = await db.transaction(async tx => {
        const [image] = await tx.insert(messageImages).values({
          messageId,
          cloudinaryPublicId: uploadResult.publicId,
          secureUrl: uploadResult.secureUrl,
        }).returning();
        if (owner) await recordActivity(tx, owner, "photo", conversationId);
        return image.id;
      });
    } catch (insertError) {
      // The file is already stored; if binding it to the database fails,
      // delete it so it cannot become an orphan.
      try {
        await deleteStoredImage(uploadResult.publicId);
      } catch {
        console.error(
          "Failed to delete orphaned uploaded image",
          messageId
        );
      }
      throw insertError;
    }

    return {
      success: true,
      publicId: uploadResult.publicId,
      secureUrl: uploadResult.secureUrl,
      conversationId,
      imageId,
    };
  } catch {
    console.error("Crop photo upload failed");
    return { error: "Upload failed. Please try again." };
  }
}
