import { createHash } from "node:crypto";
import { cookies, headers } from "next/headers";
import { and, eq, sql } from "drizzle-orm";
import { guestIp } from "@/lib/guest-ip";
import { db, conversations } from "@/lib/data/dal";
import { guestPrompts } from "@/lib/data/dal/schema";
import { GUEST_ACCESS_HOURS } from "@/lib/jobs";
import { loadConversation } from "@/lib/data/load-conversation";

export const guestCookie = process.env.NODE_ENV === "production"
  ? "__Host-farmhack-guest" : "farmhack-guest";

export function guestOwner(token: string) {
  return "guest:" + createHash("sha256").update(token).digest("hex");
}

export async function guestReceipt() {
  const token = (await cookies()).get(guestCookie)?.value;
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const owner = guestOwner(token);
  // Enforce expiry on the server even if an old cookie is replayed.
  const [row] = await db.select({ id: conversations.id }).from(conversations)
    .where(and(
      eq(conversations.userId, owner),
      sql`${conversations.createdAt} > (now() at time zone 'UTC') - make_interval(hours => ${GUEST_ACCESS_HOURS})`,
    )).limit(1);
  return row ? { owner, id: row.id } : null;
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
  const ip = guestIp(await headers());
  if (!ip) return { state: "unavailable" } as const;
  const [used] = await db.select({ createdAt: guestPrompts.createdAt })
    .from(guestPrompts).where(eq(guestPrompts.ip, ip)).limit(1);
  return { state: used ? "used" : "ready" } as const;
}
