import { sql } from "drizzle-orm";
import { MANUAL_ATTEMPTS, nextTryBy } from "@/lib/jobs";
import { answersPaused } from "./answer-pause";
import { db } from "./dal/db";

export type RetryStatus = { nextTryAt: Date | null; canTryNow: boolean };

/**
 * When the question waiting in this chat will be tried again. The time is null
 * when nothing is scheduled: answers are paused, or the worker has no password
 * and so cannot run. Never promise a retry that will not happen.
 */
export async function retryStatus(conversationId: number, now = new Date()): Promise<Map<number, RetryStatus>> {
  const { rows } = await db.execute<{ message_id: number; attempts: number; available: string; ahead: number }>(sql`
    select j.message_id, j.attempts, (extract(epoch from j.available_at) * 1000)::bigint::text as available,
      (select count(*)::int from assessment_jobs o where o.status = 'queued'
        and (o.available_at, o.id) < (j.available_at, j.id)) as ahead
    from assessment_jobs j where j.conversation_id = ${conversationId} and j.status = 'queued'`);
  if (!rows.length) return new Map();
  const paused = await answersPaused();
  return new Map(rows.map((row) => [row.message_id, {
    nextTryAt: paused || !process.env.CRON_SECRET ? null : nextTryBy(new Date(Number(row.available)), now, row.ahead),
    canTryNow: !paused && row.attempts < MANUAL_ATTEMPTS,
  }]));
}
