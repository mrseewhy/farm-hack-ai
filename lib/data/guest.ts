import { createHash } from "node:crypto";
import { cookies, headers } from "next/headers";
import { and, desc, eq, sql } from "drizzle-orm";
import { guestIp } from "@/lib/guest-ip";
import { db, conversations } from "@/lib/data/dal";
import { guestRefusal } from "@/lib/data/guest-limit";
import { guestKey } from "@/lib/guest-limit";
import { GUEST_ACCESS_HOURS } from "@/lib/jobs";
import { loadConversation } from "@/lib/data/load-conversation";

export const guestCookie = process.env.NODE_ENV === "production"
  ? "__Host-farmhack-guest" : "farmhack-guest";

/** Says only that this browser has asked. It outlives a chat that was closed, deleted or saved. */
const askedCookie = `${guestCookie}-asked`;

export async function hasAsked() {
  return (await cookies()).has(askedCookie);
}

/** Drop this browser's receipt. It may ask again 24 hours after its question, as before. */
export async function forgetGuest(asked?: Date) {
  const jar = await cookies();
  const options = { path: "/", secure: process.env.NODE_ENV === "production", httpOnly: true, sameSite: "lax" } as const;
  jar.set(guestCookie, "", { ...options, maxAge: 0 });
  const left = asked ? Math.ceil((asked.getTime() + GUEST_ACCESS_HOURS * 60 * 60_000 - Date.now()) / 1000) : 0;
  if (left > 0) jar.set(askedCookie, "1", { ...options, maxAge: left });
}

export function guestOwner(token: string) {
  return "guest:" + createHash("sha256").update(token).digest("hex");
}

export async function guestReceipt() {
  const token = (await cookies()).get(guestCookie)?.value;
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const owner = guestOwner(token);
  // Enforce expiry on the server even if an old cookie is replayed.
  const [row] = await db.select({ id: conversations.id, createdAt: conversations.createdAt }).from(conversations)
    .where(and(
      eq(conversations.userId, owner),
      sql`${conversations.createdAt} > (now() at time zone 'UTC') - make_interval(hours => ${GUEST_ACCESS_HOURS})`,
    )).orderBy(desc(conversations.id)).limit(1);
  return row ? { owner, ...row } : null;
}

// Never fetch a transcript by IP. Two farmers can share a mobile network.
export async function getGuestChat() {
  const receipt = await guestReceipt();
  if (receipt) {
    const chat = await loadConversation(receipt.owner, receipt.id);
    if (!chat) return { state: "used", chat } as const;
    const closesAt = new Date(chat.createdAt.getTime() + GUEST_ACCESS_HOURS * 60 * 60_000);
    // Do not offer a time the guest will not be here to see.
    const messages = chat.messages.map((message) => message.retry?.nextTryAt && message.retry.nextTryAt > closesAt
      ? { ...message, retry: { ...message.retry, nextTryAt: null } } : message);
    return { state: "used", chat: { ...chat, messages }, closesAt } as const;
  }
  if (await hasAsked()) return { state: "used" } as const;
  const ip = guestIp(await headers());
  const key = ip && guestKey(ip);
  if (!key) return { state: "unavailable" } as const;
  return { state: await guestRefusal(key) ?? "ready" } as const;
}
