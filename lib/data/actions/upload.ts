"use server";

import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { db } from "@/lib/data/dal";
import { messageImages, messages } from "@/lib/data/dal";
import { hasAccepted } from "@/lib/data/consents";
import { ownMessage } from "@/lib/data/public-chat";
import { isPublicId } from "@/lib/public-id";
import { storePhoto } from "@/lib/data/store-photo";
import { eq } from "drizzle-orm";

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
const ALLOWED_TYPES = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
const MAX_IMAGES_PER_CONVERSATION = 5;

/**
 * Upload a crop photo to Cloudinary.
 * Returns { success, imageId } or { error }.
 */
export async function uploadCropImage(formData: FormData, message: string) {
  "use server";

  const file = formData.get("file") as File | null;
  if (!file || !isPublicId(message)) {
    return { error: "Missing file or message" };
  }

  // Validate file type
  if (!ALLOWED_TYPES.includes(file.type)) {
    return { error: "Invalid image type. Use JPEG, PNG, or WebP." };
  }

  // Validate file size
  if (file.size > MAX_FILE_SIZE) {
    return { error: "Image too large. Maximum 10MB." };
  }

  // Get authenticated user
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session?.user) {
    return { error: "Not authenticated" };
  }

  const user = session.user;

  if (!await db.transaction((tx) => hasAccepted(tx, user.id))) {
    return { error: "Accept the Privacy Policy before you send a photo." };
  }

  // Verify the message belongs to this farmer BEFORE uploading to storage, so a
  // failed check never leaves a file behind.
  const own = await ownMessage(user.id, message);
  if (!own) return { error: "Message not found" };
  const { conversationId, messageId } = own;

  // Validate image count per conversation
  const existingImages = await db
    .select({ id: messageImages.id })
    .from(messageImages)
    .innerJoin(messages, eq(messageImages.messageId, messages.id))
    .where(eq(messages.conversationId, conversationId));
  if (existingImages.length >= MAX_IMAGES_PER_CONVERSATION) {
    return {
      error: `Maximum ${MAX_IMAGES_PER_CONVERSATION} images per conversation reached.`,
    };
  }

  return storePhoto(file, conversationId, messageId, user.id);
}
