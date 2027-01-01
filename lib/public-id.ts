/**
 * Row numbers stay inside the server. Links, pages and requests use the random
 * public_id of a chat, message, photo or decision, so they give away neither
 * how many there are nor what to try next. It is not a password: every read
 * still checks who is asking.
 */
export const isPublicId = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);

/** The start of a chat's public id, short enough to read out or write down: "A1B2-C3D4". */
export const chatReference = (publicId: string) => `${publicId.slice(0, 4)}-${publicId.slice(4, 8)}`.toUpperCase();

/** "A1B2-C3D4", "a1b2c3d4" and "A1B2 C3D4" all give "a1b2c3d4". Null for anything else. */
export function readReference(text: string): string | null {
  // A space typed in the address bar arrives as %20.
  const code = text.toLowerCase().replace(/%20|[\s-]/g, "");
  return /^[0-9a-f]{8}$/.test(code) ? code : null;
}
