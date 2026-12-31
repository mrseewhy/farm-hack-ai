import { sql, type SQL } from "drizzle-orm";
import { db } from "./dal/db";
import { DUE_HOURS, REASONS, SAMPLE_EVERY, type Reason } from "@/lib/triage";

type Tx = Pick<typeof db, "execute">;

const priorityOf = sql.join((Object.keys(REASONS) as Reason[]).map(
  (reason) => sql`when ${sql.raw(`'${reason}'`)} then ${sql.raw(String(REASONS[reason].priority))}`), sql` `);
const hoursOf = sql.join(DUE_HOURS.map(
  (hours, priority) => sql`when ${sql.raw(String(priority))} then ${sql.raw(String(hours))}`), sql` `);

/**
 * One row for each answer that staff should see, however many reasons it has.
 * The queue, dashboard counts and overdue alert all read this.
 *
 * Each reason has its own clock, and the earliest due time wins, so a new
 * report about harm cannot inherit a slower one. "Needs follow-up" keeps a case
 * open and restarts its clocks. Approved or unsafe closes it, until a report
 * arrives that staff had not seen. That never restores withdrawn advice. A
 * request to restore it waits here for a second person.
 *
 * A withdrawal, a farmer's permission to be contacted or an open follow-up also
 * keeps a case here until staff close it. Their next check sets the due time,
 * unless something newer than their last entry needs attention first.
 */
export const reviewCases = sql`(
  select a.id, a.conversation_id, k.*,
    k.due_in < 0 as overdue,
    staff.id as assignee, staff.name as assignee_name,
    second.id as backup, second.name as backup_name
  from assessments a
  left join lateral (
    select r.decision, r.seen_report_id, r.created_at from safety_reviews r
    where r.assessment_id = a.id order by r.id desc limit 1
  ) latest on true
  left join lateral (
    select r.id, r.created_at, r.acknowledged_at from safety_reviews r where r.decision = 'unsafe' and r.id = (
      select max(d.id) from safety_reviews d where d.assessment_id = a.id and d.decision in ('unsafe', 'approved'))
  ) taken on true
  left join lateral (
    select u.*, u.next_check is null as closed from case_updates u where u.assessment_id = a.id order by u.id desc limit 1
  ) entry on true
  left join contact_permissions agreed on agreed.assessment_id = a.id and agreed.contact is not null
  cross join lateral (
    select taken.id is not null and not coalesce(entry.closed and entry.seen_review_id >= taken.id, false) as open_withdrawal,
      taken.acknowledged_at is not null or exists (select 1 from case_updates u
        where u.assessment_id = a.id and u.contact = 'reached' and u.seen_review_id >= taken.id) as informed,
      -- The end of the chosen day in Nigeria.
      case when entry.seen_review_id >= coalesce(taken.id, 0) and entry.created_at >= coalesce(agreed.agreed_at, entry.created_at)
        then (entry.next_check + 1)::timestamp at time zone 'Africa/Lagos' at time zone 'UTC' end as planned
  ) track
  cross join lateral (
    select
      coalesce(bool_or(open), false) as pending,
      -- A closed case is described by everything that once put it here.
      coalesce(min(priority) filter (where open), min(priority))::int as priority,
      coalesce(array_agg(distinct reason) filter (where open), array_agg(distinct reason)) as reasons,
      (extract(epoch from (now() at time zone 'UTC') - min(raised) filter (where open)) / 60)::int as waiting,
      floor(extract(epoch from min(coalesce(planned, clock + make_interval(hours => case priority ${hoursOf} end)))
        filter (where open) - (now() at time zone 'UTC')) / 60)::int as due_in
    from (
      select reason, raised, case reason ${priorityOf} end as priority,
        tracked or latest.decision is null or latest.decision = 'needs_follow_up' or reason = 'restore'
          or report > latest.seen_report_id as open,
        case when tracked then track.planned end as planned,
        case when tracked or latest.decision is null or report > latest.seen_report_id then raised else latest.created_at end as clock
      from (
        select 'spreading' as reason, a.created_at as raised, 0 as report, false as tracked where a.spreading
        union all
        select level, a.created_at, 0, false
          from (select a.structured_result::jsonb -> 'uncertainty' ->> 'level' as level) u where level in ('high', 'medium')
        union all
        select 'sample', a.created_at, 0, false
          where a.structured_result::jsonb -> 'uncertainty' ->> 'level' = 'low' and a.id % ${sql.raw(String(SAMPLE_EVERY))} = 0
        union all
        select case when p.source = 'feedback' then 'feedback'
            when p.reason in ('harmful', 'worse') then p.reason else 'concern' end, p.created_at, p.id, false
          from answer_reports p where p.assessment_id = a.id
        union all
        select 'restore', latest.created_at, 0, false where latest.decision = 'reinstate_requested'
        union all
        select 'undelivered', taken.created_at, 0, true where track.open_withdrawal and not track.informed
        union all
        select 'follow_up', greatest(taken.acknowledged_at, agreed.agreed_at, entry.created_at), 0, true
          where (track.open_withdrawal or agreed.contact is not null or not entry.closed)
            and not (track.open_withdrawal and not track.informed)
      ) causes
    ) timed
  ) k
  left join review_assignments s on s.assessment_id = a.id
  -- Someone who has left or been suspended no longer holds a case.
  left join "user" staff on staff.id = s.assignee_id and staff.role in ('admin', 'manager', 'reviewer') and staff.banned is not true
  left join "user" second on second.id = s.backup_id and second.role in ('admin', 'manager', 'reviewer') and second.banned is not true
  where k.reasons is not null
)`;

export type ReviewCase = {
  id: number; conversation_id: number; pending: boolean; priority: 0 | 1 | 2; reasons: Reason[];
  /** Minutes. Null once closed. A negative due_in is overdue. */
  waiting: number | null; due_in: number | null; overdue: boolean | null;
  assignee: string | null; assignee_name: string | null;
  backup: string | null; backup_name: string | null;
};

export async function readCases(where: SQL = sql`true`): Promise<ReviewCase[]> {
  // An overdue case rises one level, then the earliest due time goes first.
  const { rows } = await db.execute<ReviewCase>(sql`
    select * from ${reviewCases} c where ${where}
    order by c.pending desc, greatest(c.priority - (case when c.overdue then 1 else 0 end), 0), c.due_in, c.id desc
  `);
  // Most serious reason first.
  return rows.map((row) => ({
    ...row, reasons: row.reasons.toSorted((a, b) => REASONS[a].priority - REASONS[b].priority),
  }));
}

/**
 * The only cases an outside reviewer may open: open ones assigned to them, and
 * overdue ones they back up. Access ends when the case closes or moves on.
 */
export const reviewerCase = (reviewer: string) =>
  sql`c.pending and (c.assignee = ${reviewer} or (c.backup = ${reviewer} and c.overdue))`;

export type CaseCounts = { pending: number; overdue: number; urgentOverdue: number; unassignedOverdue: number };

export async function countCases(): Promise<CaseCounts> {
  const { rows: [counts] } = await db.execute<CaseCounts>(sql`
    select count(*)::int as pending,
      count(*) filter (where overdue)::int as overdue,
      count(*) filter (where overdue and priority = 0)::int as "urgentOverdue",
      count(*) filter (where overdue and assignee is null)::int as "unassignedOverdue"
    from ${reviewCases} c where c.pending
  `);
  return counts;
}

export async function reviewStaff() {
  const { rows } = await db.execute<{ id: string; name: string; role: string }>(sql`
    select id, name, role from "user" where role in ('admin', 'manager', 'reviewer') and banned is not true order by lower(name), id
  `);
  return rows;
}

export type Assignment = { assignee: string | null; backup: string | null };

/**
 * Give a case a reviewer and backup. `was` is what the form showed, so one
 * person cannot silently undo another's change. Returns a message on refusal.
 */
export async function assignCase(
  tx: Tx, actor: string, assessmentId: number, next: Assignment, was: Assignment,
): Promise<string | null> {
  if (next.backup && !next.assignee) return "Choose a reviewer before choosing a backup.";
  if (next.backup && next.backup === next.assignee) return "The backup must be a different person.";
  const { rows: found } = await tx.execute(sql`select 1 from assessments where id = ${assessmentId} for update`);
  if (!found.length) return "This answer no longer exists.";

  const { rows: [current] } = await tx.execute<Assignment>(sql`
    select c.assignee, c.backup from ${reviewCases} c where c.id = ${assessmentId}`);
  if (!current) return "This answer does not need a review.";
  if (current.assignee !== was.assignee || current.backup !== was.backup) {
    return "Someone else changed this assignment. Check it and try again.";
  }
  if (!next.assignee) {
    const { rows: [last] } = await tx.execute<{ failed: boolean }>(sql`
      select contact = 'failed' and next_check is not null as failed from case_updates
      where assessment_id = ${assessmentId} order by id desc limit 1`);
    if (last?.failed) return "The last attempt to reach this farmer failed, so someone must keep this case.";
  }
  const people = [next.assignee, next.backup].filter((id) => id !== null);
  if (people.length) {
    const { rows } = await tx.execute(sql`select id from "user" where role in ('admin', 'manager', 'reviewer')
      and banned is not true and id in (${sql.join(people.map((id) => sql`${id}`), sql`, `)}) for share`);
    if (rows.length !== people.length) return "That person can no longer review cases. Choose someone else.";
  }
  await tx.execute(sql`
    insert into review_assignments (assessment_id, assignee_id, backup_id, assigned_by)
    values (${assessmentId}, ${next.assignee}, ${next.backup}, ${actor})
    on conflict (assessment_id) do update set assignee_id = excluded.assignee_id,
      backup_id = excluded.backup_id, assigned_by = excluded.assigned_by, updated_at = now()
  `);
  await tx.execute(sql`
    insert into admin_audit_events (admin_id, action, target_type, target_id, metadata)
    values (${actor}, 'assign_review', 'assessment', ${String(assessmentId)}, ${JSON.stringify(next)})
  `);
  return null;
}
