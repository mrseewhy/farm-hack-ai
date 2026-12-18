import { isIP } from "node:net";

// The edge must overwrite the chosen header with a single client address.
// Never fall back to a user-supplied chain or a shared "unknown" bucket.
export function guestIp(headers: Pick<Headers, "get">, env: Record<string, string | undefined> = process.env) {
  const name = env.VERCEL === "1" ? "x-vercel-forwarded-for"
    : env.FARMHACK_TRUSTED_IP_HEADER?.trim() ||
      (env.NODE_ENV === "development" ? "x-forwarded-for" : undefined);
  if (!name || !/^[a-z0-9-]+$/i.test(name)) return null;
  const value = headers.get(name)?.trim();
  if (!value || value.includes("%") || !isIP(value)) return null;
  if (isIP(value) === 4) return value;
  const canonical = new URL(`http://[${value}]/`).hostname.slice(1, -1);
  const mapped = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(canonical);
  if (!mapped) return canonical;
  const hi = parseInt(mapped[1], 16);
  const lo = parseInt(mapped[2], 16);
  return [hi >> 8, hi & 255, lo >> 8, lo & 255].join(".");
}
