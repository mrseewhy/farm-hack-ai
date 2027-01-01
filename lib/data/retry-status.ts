import { sql } from "drizzle-orm";
import { MANUAL_ATTEMPTS, nextTryBy } from "@/lib/jobs";
import { answersPaused } from "./answer-pause";
import { db } from "./dal/db";

export type RetryStatus = { nextTryAt: Date | null; canTryNow: boolean };

/**
 * For each unanswered question in this chat: when it will be tried again, and
 * whether the farmer may try it now. The time is null when nothing is
 * scheduled: answers are paused, or the worker has no password and so cannot
 * run. Never promise a retry that will not happen.
 */
export async function retryStatus(conversationId: number, now = new Date()): Promise<Map<number, RetryStatus>> {
  const { rows } = await db.execute<{ id: number; tries: number; available: string | null; ahead: number }>(sql`
    select m.id, greatest(m.ai_attempts, j.attempts + 1) as tries,
      case when j.status = 'queued' then (extract(epoch from j.available_at) * 1000)::bigint::text end as available,
      (select count(*)::int from assessment_jobs o where o.status = 'queued'
        and (o.available_at, o.id) < (j.available_at, j.id)) as ahead
    from messages m left join assessment_jobs j on j.message_id = m.id
    where m.conversation_id = ${conversationId} and m.role = 'user'
      and not exists (select 1 from assessments a where a.message_id = m.id)`);
  if (!rows.length) return new Map();
  const paused = await answersPaused();
  return new Map(rows.map((row) => [row.id, {
    nextTryAt: paused || !process.env.CRON_SECRET || !row.available ? null : nextTryBy(new Date(Number(row.available)), now, row.ahead),
    canTryNow: !paused && row.tries < 1 + MANUAL_ATTEMPTS,
  }]));
}
