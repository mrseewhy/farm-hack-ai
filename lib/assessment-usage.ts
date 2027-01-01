import { sql } from "drizzle-orm";
import { db } from "@/lib/data/dal/db";
import { hasAccepted } from "@/lib/data/consents";
import { MAX_AI_ATTEMPTS } from "@/lib/jobs";
import { dailyAssessmentLimit } from "@/lib/rate-limit";

export class UsageUnavailable extends Error {}

// Serialize only the short reservation transaction, never the provider call.
// The same message keeps one slot across retries, even when chat rows vanish.
// Every call to the AI passes here, so this is also where the question's one
// limit is enforced. `limit` is lower when a person asked for the retry.
export async function reserveUsage(userId: string, messageId: number, limit = MAX_AI_ATTEMPTS) {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${userId}, 0))`
    );
    // The last check before the AI, so it also covers retries by the worker. A
    // question asked under an earlier policy version may still be answered.
    if (!userId.startsWith("guest:") && !await hasAccepted(tx, userId, "any")) {
      throw new UsageUnavailable("policy");
    }
    const result = await tx.execute(sql`
      insert into assessment_usage (user_id, message_id, attempted_at, lease_until)
      select ${userId}, ${messageId}, now(), now() + interval '3 minutes'
      where (select count(*) from assessment_usage
             where user_id = ${userId} and created_at > now() - interval '24 hours'
             and message_id <> ${messageId}) < ${dailyAssessmentLimit()}
      on conflict (message_id) do update
        set lease_until = excluded.lease_until, attempted_at = now(),
            created_at = case when assessment_usage.created_at <= now() - interval '24 hours'
              then now() else assessment_usage.created_at end
        where assessment_usage.user_id = excluded.user_id
          and (assessment_usage.attempted_at is null or assessment_usage.attempted_at < now() - interval '15 seconds')
          and (assessment_usage.lease_until is null or assessment_usage.lease_until < now())
      returning lease_until::text as lease_until
    `);
    const lease = result.rows[0]?.lease_until as string | undefined;
    if (!lease) {
      const active = await tx.execute(sql`
        select lease_until >= now() as running from assessment_usage
        where message_id = ${messageId} and (lease_until >= now() or attempted_at >= now() - interval '15 seconds')
      `);
      throw new UsageUnavailable(active.rows[0]?.running ? "running" : active.rowCount ? "cooldown" : "limited");
    }
    const { rowCount } = await tx.execute(sql`
      update messages set ai_attempts = ai_attempts + 1 where id = ${messageId} and ai_attempts < ${limit}`);
    if (!rowCount) throw new UsageUnavailable("exhausted");
    return lease;
  });
}

export async function releaseUsage(messageId: number, lease: string) {
  await db.execute(sql`
    update assessment_usage set lease_until = null
    where message_id = ${messageId} and lease_until = ${lease}::timestamptz
  `);
}

/** Give back a try that was not a real one: a set-up fault, or answers paused by staff. */
export async function refundAttempt(messageId: number) {
  await db.execute(sql`update messages set ai_attempts = greatest(ai_attempts - 1, 0) where id = ${messageId}`);
}
