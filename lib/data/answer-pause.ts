import { sql } from "drizzle-orm";
import { db } from "./dal/db";

type Tx = Pick<typeof db, "execute">;

/** New AI answers are paused. The question is kept and answered after they resume. */
export class AnswersPaused extends Error {
  constructor() { super("Answers are paused"); }
}

export type Pause = { id: number; reason: string; pausedBy: string; pausedAt: Date };

const LOCK = sql`hashtextextended('vunata-answer-pause', 0)`;

export async function answersPaused(tx: Tx = db): Promise<boolean> {
  return (await tx.execute(sql`select 1 from answer_pauses where resumed_at is null`)).rows.length > 0;
}

/**
 * Call this in the transaction that saves an answer. It waits for a pause that
 * is being saved, so once staff see "paused" no answer already being written
 * can still reach a farmer.
 */
export async function requireAnswersRunning(tx: Tx) {
  await tx.execute(sql`select pg_advisory_xact_lock_shared(${LOCK})`);
  if (await answersPaused(tx)) throw new AnswersPaused();
}

export async function currentPause(): Promise<Pause | null> {
  const { rows: [row] } = await db.execute<{ id: number; reason: string; by: string | null; at: string }>(sql`
    select p.id, p.reason, u.name as by, p.paused_at as at from answer_pauses p left join "user" u on u.id = p.paused_by
    where p.resumed_at is null`);
  return row ? { id: row.id, reason: row.reason, pausedBy: row.by ?? "Former team member", pausedAt: new Date(row.at) } : null;
}

const audit = (tx: Tx, actor: string, action: "pause_answers" | "resume_answers", id: number) => tx.execute(sql`
  insert into admin_audit_events (admin_id, action, target_type, target_id) values (${actor}, ${action}, 'answer_pause', ${String(id)})`);

/** Internal only. `actor` must come from a staff session. Returns false when answers were already paused. */
export async function pauseAnswers(tx: Tx, actor: string, reason: string): Promise<boolean> {
  await tx.execute(sql`select pg_advisory_xact_lock(${LOCK})`);
  if (await answersPaused(tx)) return false;
  const { rows: [{ id }] } = await tx.execute<{ id: number }>(sql`
    insert into answer_pauses (reason, paused_by) values (${reason}, ${actor}) returning id`);
  await audit(tx, actor, "pause_answers", id);
  return true;
}

/** Internal only. `actor` must be an administrator. Ends the exact pause they were shown. */
export async function resumeAnswers(tx: Tx, actor: string, id: number, note: string): Promise<boolean> {
  await tx.execute(sql`select pg_advisory_xact_lock(${LOCK})`);
  const { rows } = await tx.execute(sql`
    update answer_pauses set resumed_by = ${actor}, resumed_at = now(), resume_note = ${note}
    where id = ${id} and resumed_at is null returning id`);
  if (!rows.length) return false;
  await audit(tx, actor, "resume_answers", id);
  return true;
}
