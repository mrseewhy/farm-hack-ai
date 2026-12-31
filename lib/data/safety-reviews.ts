import { sql } from "drizzle-orm";
import type { db } from "./dal/db";
import { isReviewer } from "@/lib/roles";
import { reviewCases, reviewerCase } from "./review-cases";
import { withdrawn } from "@/lib/review-policy";
import type { ReviewInput } from "./validation/review";

type Tx = Pick<typeof db, "execute">;

/**
 * Save one staff decision about an answer. Internal only: `actor` must come
 * from the signed-in session. Returns a message on refusal. An outside reviewer
 * may decide only on a case that is still theirs when the decision is saved.
 *
 * Decisions on one answer are saved one at a time, and only by someone who has
 * seen the latest one. Withdrawn advice returns after two different people
 * agree: one asks to restore it, and another approves. Any other decision in
 * between ends the request.
 */
export async function saveReview(tx: Tx, actor: string, input: ReviewInput, role: string): Promise<string | null> {
  const { assessmentId, decision, notes, correction, seenReviewId, seenReportId } = input;
  const { rows: [answer] } = await tx.execute<{ reply: number | null }>(sql`
    select assistant_message_id as reply from assessments where id = ${assessmentId} for update`);
  if (!answer) return "This answer no longer exists.";

  // Assignments change under the same lock, so this cannot go out of date.
  if (isReviewer(role)) {
    const { rows } = await tx.execute(sql`
      select 1 from ${reviewCases} c where c.id = ${assessmentId} and ${reviewerCase(actor)}`);
    if (!rows.length) return "This case is no longer assigned to you.";
  }

  // A separate query, so it sees whatever was saved while waiting for the lock.
  const { rows: [state] } = await tx.execute<{ withdrawn: boolean; id: number | null; decision: string | null; admin_id: string | null }>(sql`
    select ${withdrawn} as withdrawn, latest.* from assessments left join lateral (
      select r.id, r.decision, r.admin_id from safety_reviews r
      where r.assessment_id = assessments.id order by r.id desc limit 1
    ) latest on true where assessments.id = ${assessmentId}`);
  if ((state.id ?? 0) !== seenReviewId) {
    return "A newer decision was saved while this page was open. Read it below, then try again.";
  }
  const requested = state.decision === "reinstate_requested";
  if (decision === "approved" && state.withdrawn) {
    if (!requested) return "This advice was withdrawn. Ask to restore it, so that a second person can check it.";
    if (state.admin_id === actor) return "You asked to restore this advice, so someone else must approve it.";
  }
  if (decision === "reinstate_requested") {
    if (!state.withdrawn) return "This advice is not withdrawn.";
    if (requested) return "Someone has already asked to restore this advice.";
  }
  if (correction && answer.reply === null) return "This older answer has no reply to attach a correction to.";

  const { rows: [review] } = await tx.execute<{ id: number }>(sql`
    insert into safety_reviews (assessment_id, admin_id, decision, notes, correction, seen_report_id)
    values (${assessmentId}, ${actor}, ${decision}, ${notes}, ${correction || null},
      -- Never above a real report, so a wrong number cannot hide a later one.
      least(${seenReportId}::int, (select coalesce(max(p.id), 0) from answer_reports p where p.assessment_id = ${assessmentId})))
    returning id`);
  await tx.execute(sql`
    insert into admin_audit_events (admin_id, action, target_type, target_id, metadata)
    values (${actor}, 'record_safety_review', 'assessment', ${String(assessmentId)},
      ${JSON.stringify({
        decision, reviewId: review.id, corrected: Boolean(correction), role,
        scope: isReviewer(role) ? "assigned case" : "all cases", seenReviewId, seenReportId,
      })})`);
  return null;
}
