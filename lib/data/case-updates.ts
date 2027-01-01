import { sql, type SQL } from "drizzle-orm";
import type { db } from "./dal/db";
import { reviewCases } from "./review-cases";
import { withdrawn } from "@/lib/review-policy";
import { CONTACT_ATTEMPTS, MAX_CHECK_DAYS, type Reason } from "@/lib/triage";
import type { CaseUpdateInput, PermissionInput, ReceiptInput } from "./validation/case";

type Tx = Pick<typeof db, "execute">;

// Internal only. `owner` must come from the session or guest receipt, and
// `actor` from the staff session. Every change locks the answer first.

async function ownedAnswer(tx: Tx, owner: string, messageId: number) {
  const { rows: [answer] } = await tx.execute<{ id: number; conversation_id: number }>(sql`
    select a.id, a.conversation_id from assessments a join conversations c on c.id = a.conversation_id
    where a.assistant_message_id = ${messageId} and c.user_id = ${owner} for update of a`);
  return answer ?? null;
}

/**
 * Record that the farmer opened a withdrawal notice, or confirmed reading it.
 * It counts only for the exact decision they were shown, so confirming an old
 * correction never covers a newer one.
 */
export async function saveReceipt(tx: Tx, owner: string, input: ReceiptInput): Promise<boolean> {
  const answer = await ownedAnswer(tx, owner, input.messageId);
  if (!answer) return false;
  const { rows } = await tx.execute(sql`
    update safety_reviews set shown_at = coalesce(shown_at, now()),
      acknowledged_at = case when ${input.read}::boolean then coalesce(acknowledged_at, now()) else acknowledged_at end
    where public_id = ${input.reviewId}::uuid and id = (
      select r.id from safety_reviews r where r.assessment_id = ${answer.id} and r.decision in ('unsafe', 'approved')
      order by r.id desc limit 1
    ) and decision = 'unsafe' returning id`);
  return rows.length > 0;
}

/** Save the farmer's permission to be contacted. Only for reported or withdrawn answers. */
export async function givePermission(tx: Tx, owner: string, input: PermissionInput) {
  const answer = await ownedAnswer(tx, owner, input.messageId);
  if (!answer) return null;
  const { rows } = await tx.execute(sql`
    insert into contact_permissions (assessment_id, method, contact)
    select assessments.id, ${input.method}, ${input.contact} from assessments
    where assessments.id = ${answer.id}
      and (${withdrawn} or exists (select 1 from answer_reports p where p.assessment_id = assessments.id))
    on conflict (assessment_id) do update set method = excluded.method, contact = excluded.contact,
      agreed_at = now(), ended_at = null
    returning assessment_id`);
  return rows.length ? { conversationId: answer.conversation_id } : null;
}

const endPermission = (tx: Tx, where: SQL) => tx.execute(sql`
  update contact_permissions set contact = null, ended_at = now() where contact is not null and ${where}`);

/** Withdraw that permission. The number is deleted at once. */
export async function stopPermission(tx: Tx, owner: string, messageId: number) {
  const answer = await ownedAnswer(tx, owner, messageId);
  if (!answer) return null;
  await endPermission(tx, sql`assessment_id = ${answer.id}`);
  return { conversationId: answer.conversation_id };
}

type State = {
  reasons: Reason[] | null; pending: boolean | null; assignee: string | null;
  update_id: number; review_id: number; permission: boolean; informed: boolean; failed: number;
};

/**
 * Record one contact attempt, visit decision or check, and close the case when
 * nothing is outstanding. Entries are never edited. Returns a message on refusal.
 */
export async function saveCaseUpdate(tx: Tx, actor: string, input: CaseUpdateInput): Promise<string | null> {
  const { assessmentId: id, contact, visit, nextCheck, close, note } = input;
  const { rows: found } = await tx.execute(sql`select 1 from assessments where id = ${id} for update`);
  if (!found.length) return "This answer no longer exists.";

  // A separate query, so it sees whatever was saved while waiting for the lock.
  const { rows: [now] } = await tx.execute<State>(sql`
    select c.reasons, c.pending, c.assignee,
      coalesce((select max(u.id) from case_updates u where u.assessment_id = a.id), 0) as update_id,
      coalesce((select max(r.id) from safety_reviews r where r.assessment_id = a.id), 0) as review_id,
      exists (select 1 from contact_permissions p where p.assessment_id = a.id and p.contact is not null) as permission,
      coalesce((select r.acknowledged_at is not null from safety_reviews r
        where r.id = ruling.id and r.decision = 'unsafe'), false)
        or exists (select 1 from ${sinceClosure} u where u.contact = 'reached') as informed,
      (select count(*)::int from ${sinceClosure} u where u.contact = 'failed') as failed
    from assessments a left join ${reviewCases} c on c.id = a.id
    left join lateral (select r.id from safety_reviews r where r.assessment_id = a.id
      and r.decision in ('unsafe', 'approved') order by r.id desc limit 1) ruling on true
    where a.id = ${id}`);
  if (!now.reasons) return "This answer does not need a review.";
  if (now.update_id !== input.seenUpdateId || now.review_id !== input.seenReviewId || (close && now.permission && !input.seenPermission)) {
    return "This case changed while the page was open. Read the latest entries, then try again.";
  }
  if (contact !== "none" && !now.permission) {
    return "The farmer has not agreed to be contacted, or has withdrawn permission. Choose “No contact”.";
  }
  if (close) {
    if (now.reasons.some((reason) => now.pending && reason !== "undelivered" && reason !== "follow_up")) {
      return "Save a decision about the advice before closing this case.";
    }
    if (visit === "undecided" || visit === "planned") return "Say whether a visit was needed, or that it is done, before closing.";
    const informed = now.informed || contact === "reached";
    if (!informed && now.permission && now.failed + (contact === "failed" ? 1 : 0) < CONTACT_ATTEMPTS) {
      return `The farmer agreed to be contacted. Reach them, or record ${CONTACT_ATTEMPTS} failed attempts, before closing.`;
    }
  } else {
    if (!nextCheck) return "Choose when to check this case next.";
    const { rows: [day] } = await tx.execute<{ ok: boolean }>(sql`
      select ${nextCheck}::date between today and today + ${MAX_CHECK_DAYS}::int as ok
      from (select (now() at time zone 'Africa/Lagos')::date as today) d`);
    if (!day.ok) return `Choose a date from today up to ${MAX_CHECK_DAYS} days ahead.`;
  }

  const { rows: [update] } = await tx.execute<{ id: number }>(sql`
    insert into case_updates (assessment_id, admin_id, seen_review_id, contact, visit, next_check, note)
    values (${id}, ${actor}, ${now.review_id}, ${contact}, ${visit}, ${close ? null : nextCheck}::date, ${note})
    returning id`);
  // Someone must own a farmer who could not be reached.
  if (!close && contact === "failed" && !now.assignee) {
    await tx.execute(sql`
      insert into review_assignments (assessment_id, assignee_id, backup_id, assigned_by)
      values (${id}, ${actor}, null, ${actor})
      on conflict (assessment_id) do update set assignee_id = excluded.assignee_id,
        backup_id = nullif(review_assignments.backup_id, excluded.assignee_id),
        assigned_by = excluded.assigned_by, updated_at = now()`);
  }
  if (close) await endPermission(tx, sql`assessment_id = ${id}`);
  await tx.execute(sql`
    insert into admin_audit_events (admin_id, action, target_type, target_id, metadata)
    values (${actor}, 'update_case', 'assessment', ${String(id)},
      ${JSON.stringify({ updateId: update.id, contact, visit, nextCheck: close ? null : nextCheck, closed: close })})`);
  return null;
}

/** Entries that belong to the current round: after the last closure and the latest withdrawal. */
const sinceClosure = sql`(
  select w.contact from case_updates w where w.assessment_id = a.id
    and w.id > coalesce((select max(z.id) from case_updates z where z.assessment_id = a.id and z.next_check is null), 0)
    and w.seen_review_id >= coalesce(case when (select r.decision from safety_reviews r where r.id = ruling.id) = 'unsafe' then ruling.id end, 0)
)`;
