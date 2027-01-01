"use server";

import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/data/dal";
import { guestReceipt } from "@/lib/data/guest";
import { ownChat } from "@/lib/data/public-chat";
import { getRequestSession } from "@/lib/request-session";

/**
 * The browser says how long its latest answer took to appear. It can only time
 * its own chat, once per question. A time that cannot be true is ignored.
 */
export async function noteAnswerSeen(chat: string | null, ms: number): Promise<void> {
  if (!z.number().int().min(0).max(24 * 60 * 60_000).safeParse(ms).success) return;
  const session = await getRequestSession();
  const id = session?.user ? await ownChat(session.user.id, chat) : (await guestReceipt())?.id;
  if (!id) return;
  await db.execute(sql`
    update question_metrics set visible_ms = ${ms}
    where message_id = (select max(message_id) from assessments where conversation_id = ${id})
      and visible_ms is null
      and ${ms} between extract(epoch from answered_at - asked_at) * 1000 - 1000
        and extract(epoch from now() - asked_at) * 1000 + 300000`);
}
