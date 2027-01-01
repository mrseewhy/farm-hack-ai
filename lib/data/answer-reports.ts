import { and, eq } from "drizzle-orm";
import type { db } from "./dal/db";
import { answerReports, assessments, conversations } from "./dal/schema";
import type { ReportInput } from "./validation/report";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Save a grower's concern against the exact answer. Internal only: `owner` must
 * come from the session or guest receipt, never from the request.
 *
 * Returns null when the answer does not exist or belongs to someone else, so
 * the two look the same to the caller. A repeat keeps the first report.
 */
export async function saveReport(
  tx: Tx, owner: string, input: ReportInput, source: "report" | "feedback" | "check" = "report",
) {
  // The lock saves reports on one answer in id order, which review-policy.ts
  // relies on to tell which reports a decision has covered.
  const [answer] = await tx
    .select({ id: assessments.id, conversationId: assessments.conversationId })
    .from(assessments)
    .innerJoin(conversations, eq(conversations.id, assessments.conversationId))
    .where(and(eq(assessments.assistantMessageId, input.messageId), eq(conversations.userId, owner)))
    .limit(1)
    .for("update", { of: assessments });
  if (!answer) return null;

  const saved = await tx.insert(answerReports).values({
    assessmentId: answer.id, source, reason: input.reason, details: input.details,
  }).onConflictDoNothing().returning({ id: answerReports.id });
  return { conversationId: answer.conversationId, created: saved.length > 0 };
}
