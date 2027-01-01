import { auth } from "@/lib/auth";
import { guestReceipt } from "@/lib/data/guest";
import { photoNumber } from "@/lib/data/public-chat";
import { findPhoto } from "@/lib/data/photo-access";
import { readStoredPhoto } from "@/lib/media";

/**
 * The only way to open a crop photo. Access is checked on every view. The
 * browser may keep a copy, but must ask again before showing it, so a repeat
 * view costs the farmer no data and still stops when access ends.
 */
const headers = {
  "Cache-Control": "private, no-cache",
  Vary: "Cookie",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Robots-Tag": "noindex",
};

export async function GET(request: Request, { params }: RouteContext<"/api/photos/[id]">) {
  const { id } = await params;
  // The same reply whether the photo is missing or belongs to someone else.
  const missing = () => new Response(null, { status: 404, headers: { ...headers, "Cache-Control": "no-store" } });
  const photoId = await photoNumber(id);
  if (!photoId) return missing();

  const session = await auth.api.getSession({ headers: request.headers });
  const photo = await findPhoto({ user: session?.user, guest: session ? null : await guestReceipt() }, photoId);
  if (!photo) return missing();

  // A stored photo never changes, so its id is enough to recognise it.
  const etag = `"photo-${id}"`;
  if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers: { ...headers, ETag: etag } });
  try {
    const bytes = await readStoredPhoto(photo);
    return new Response(new Uint8Array(bytes), { headers: { ...headers, ETag: etag, "Content-Type": "image/jpeg" } });
  } catch {
    console.error("Stored photo could not be read", id);
    return new Response(null, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
