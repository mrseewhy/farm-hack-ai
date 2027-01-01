import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { v2 as cloudinary } from "cloudinary";
import { cleanPhoto } from "@/lib/clean-photo";
import { isE2eMode } from "@/lib/e2e";

/**
 * Crop photo storage.
 *
 * Photos are stored in Cloudinary as "authenticated" files, so their address
 * opens nothing without a signature. Only this server signs, for one minute at
 * a time, and only after `lib/data/photo-access.ts` has allowed the viewer.
 *
 * Playwright cannot depend on a Cloudinary account, so E2E_MODE (development
 * only, see `lib/e2e.ts`) keeps the files in `.e2e-uploads`, outside `public`.
 */

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const E2E_PUBLIC_ID_PREFIX = "e2e/";
const LINK_SECONDS = 60;
const READ_TIMEOUT_MS = 10_000;

const localFile = (publicId: string) =>
  path.join(process.cwd(), ".e2e-uploads", path.basename(publicId.slice(E2E_PUBLIC_ID_PREFIX.length)));

/** Chosen here and not by storage, so the file can be listed for cleanup before it exists. */
export const newPhotoId = () => isE2eMode() ? `${E2E_PUBLIC_ID_PREFIX}${randomUUID()}.jpg` : `farmhackai/crops/${randomUUID()}`;

/** Cleans the photo first, so no caller can send the original to storage. Returns its storage id. */
export async function storeCropImage(original: Buffer, publicId = newPhotoId()): Promise<string> {
  const buffer = await cleanPhoto(original);
  if (isE2eMode()) {
    await mkdir(path.dirname(localFile(publicId)), { recursive: true });
    await writeFile(localFile(publicId), buffer);
    return publicId;
  }

  return new Promise<string>((resolve, reject) => {
    cloudinary.uploader
      .upload_stream(
        {
          resource_type: "image",
          type: "authenticated",
          public_id: publicId,
          overwrite: false,
          allowed_formats: ["jpg"],
        },
        (error, result) => {
          if (error) reject(error);
          else if (!result) reject(new Error("Upload returned no result"));
          else resolve(result.public_id);
        }
      )
      .end(buffer);
  });
}

/** A link to one private photo that stops working after a minute. It must never leave the server. */
export function privatePhotoLink(publicId: string, seconds = LINK_SECONDS): string {
  return cloudinary.utils.private_download_url(publicId, "jpg", {
    resource_type: "image",
    type: "authenticated",
    expires_at: Math.floor(Date.now() / 1000) + seconds,
  });
}

export type StoredPhoto = {
  publicId: string;
  /** The open address of a photo stored before photos were private. */
  publicUrl: string | null;
};

export async function readStoredPhoto({ publicId, publicUrl }: StoredPhoto): Promise<Buffer> {
  if (publicId.startsWith(E2E_PUBLIC_ID_PREFIX)) {
    if (!isE2eMode()) throw new Error("Local photos exist only in test mode");
    return readFile(localFile(publicId));
  }
  const response = await fetch(publicUrl ?? privatePhotoLink(publicId), {
    cache: "no-store", signal: AbortSignal.timeout(READ_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Photo storage replied ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

/** Used by farmer deletion, account deletion, E2E cleanup and retention. */
export async function deleteStoredImage(publicId: string): Promise<void> {
  if (publicId.startsWith(E2E_PUBLIC_ID_PREFIX)) {
    try {
      await unlink(localFile(publicId));
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code !== "ENOENT") throw error;
    }
    return;
  }

  // Older photos were stored as public files, so remove the id from both.
  // `invalidate` also clears copies kept by the delivery network.
  for (const type of ["authenticated", "upload"]) {
    // The library accepts a timeout, although its types leave it out.
    const options = { type, invalidate: true, timeout: 15_000 };
    const response = await cloudinary.uploader.destroy(publicId, options);
    if (!["ok", "not found"].includes(response?.result)) {
      throw new Error("Photo deletion was not confirmed");
    }
  }
}
