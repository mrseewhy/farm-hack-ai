"use server";

import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { db } from "@/lib/data/dal";
import { recordActivity } from "@/lib/data/activity";
import { saveReport } from "@/lib/data/answer-reports";
import { guestReceipt } from "@/lib/data/guest";
import { reportSchema, type ReportInput } from "@/lib/data/validation/report";

/**
 * Report a concern about one answer, as its signed-in owner or the guest whose
 * private receipt opens it. Withdrawn answers can be reported too, because a
 * grower may already have followed the advice.
 */
export async function reportAnswer(input: ReportInput): Promise<{ ok: boolean }> {
  const parsed = reportSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  const session = await auth.api.getSession({ headers: await headers() });
  const owner = session?.user.id ?? (await guestReceipt())?.owner;
  if (!owner) return { ok: false };

  const saved = await db.transaction(async (tx) => {
    const result = await saveReport(tx, owner, parsed.data);
    if (result?.created) await recordActivity(tx, owner, "report_answer", result.conversationId);
    return result;
  });
  return { ok: saved !== null };
}
