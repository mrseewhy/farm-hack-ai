import { createHmac } from "node:crypto";
import { isIP } from "node:net";

/** Guest questions and the codes that count them last this long. */
export const GUEST_WINDOW_HOURS = 24;

function limit(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  // A typo must never remove the limit.
  return value?.trim() && Number.isInteger(parsed) && parsed >= 1 && parsed <= 100_000 ? parsed : fallback;
}

export function guestLimits(env: Record<string, string | undefined> = process.env) {
  return { network: limit(env.GUEST_QUESTIONS_PER_NETWORK, 10), total: limit(env.GUEST_QUESTIONS_PER_DAY, 100) };
}

/**
 * The part of an address that stands for one connection. An IPv6 connection
 * has a whole /64 to itself, so counting single addresses would count nothing.
 */
export function guestNetwork(ip: string): string {
  if (isIP(ip) !== 6) return ip;
  const [head, tail] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array<string>(8 - left.length - right.length).fill("0"), ...right];
  return groups.slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(":") + "::/64";
}

/** The scrambled code kept in place of the address. Null without the secret, which turns guests away. */
export function guestKey(ip: string, secret = process.env.BETTER_AUTH_SECRET): string | null {
  return secret ? createHmac("sha256", secret).update("guest:" + guestNetwork(ip)).digest("hex") : null;
}
