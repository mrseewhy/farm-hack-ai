import sharp from "sharp";
import { looksLikeImage } from "@/lib/image";

/**
 * Turn an uploaded photo into the only copy we keep.
 *
 * Phones save the place, time and device inside a photo. Decoding it and
 * writing a new JPEG from the pixels leaves all of that behind, along with
 * anything hidden after the image data, such as a motion clip.
 *
 * Separate from `image-optimize.ts`, whose text is part of the fingerprint of
 * the recorded AI answers.
 */
export const PHOTO_MAX_EDGE = 1200;
/** Read from the file header, so a small file that unpacks to a huge picture is refused before decoding. */
export const PHOTO_MAX_PIXELS = 64 * 1024 * 1024;
const MAX_SECONDS = 10;

export class UnreadablePhotoError extends Error {}

export async function cleanPhoto(input: Buffer): Promise<Buffer> {
  if (!looksLikeImage(input)) throw new UnreadablePhotoError("Not a JPEG, PNG or WebP photo");
  try {
    // "error" refuses cut-off and damaged files, but not the harmless extra
    // bytes some phones write.
    return await sharp(input, { limitInputPixels: PHOTO_MAX_PIXELS, failOn: "error" })
      .timeout({ seconds: MAX_SECONDS })
      .autoOrient()
      .resize({ width: PHOTO_MAX_EDGE, height: PHOTO_MAX_EDGE, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#fff" })
      .jpeg({ quality: 85, mozjpeg: true })
      .toBuffer();
  } catch {
    throw new UnreadablePhotoError("Photo could not be decoded within the limits");
  }
}
