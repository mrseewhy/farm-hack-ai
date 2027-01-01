"use server";

import type { z } from "zod";
import { db } from "@/lib/data/dal";
import { recordActivity } from "@/lib/data/activity";
import { saveReport } from "@/lib/data/answer-reports";
import { currentOwner } from "@/lib/data/owner";
import { ownMessage } from "@/lib/data/public-chat";
import { reportSchema } from "@/lib/data/validation/report";

/**
 * Report a concern about one answer, as its signed-in owner or the guest whose
 * private receipt opens it. Withdrawn answers can be reported too, because a
 * grower may already have followed the advice.
 */
export async function reportAnswer(input: z.input<typeof reportSchema>): Promise<{ ok: boolean }> {
  const parsed = reportSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  const owner = await currentOwner();
  const own = owner && await ownMessage(owner, parsed.data.messageId);
  if (!owner || !own) return { ok: false };

  const saved = await db.transaction(async (tx) => {
    const result = await saveReport(tx, owner, { ...parsed.data, messageId: own.messageId });
    if (result?.created) await recordActivity(tx, owner, "report_answer", result.conversationId);
    return result;
  });
  return { ok: saved !== null };
}
