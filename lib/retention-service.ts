import { db } from "@/lib/data/dal";
import { retentionRuns } from "@/lib/data/dal/schema";
import { eq, sql } from "drizzle-orm";
import { dropOldGuestSlots } from "@/lib/data/guest-limit";
import { DELETION_LOG_DAYS } from "@/lib/data/deletion-log";
import { clearPhotos, photosWaiting } from "@/lib/data/photo-deletion";
import {
  RETENTION_BATCH_SIZE,
  retentionCutoff,
  retentionDaysFromEnv,
} from "@/lib/retention";

/**
 * Enforced retention. This is invoked by a protected cron route, not by a
 * farmer request. Old chats go in small batches until none are left. Each
 * batch deletes the records and lists their photo files in one transaction, and
 * the files are then removed from storage. A run that leaves anything behind is
 * recorded as "incomplete", and the daily health check reports it.
 */

export type RetentionSummary = {
  status: "succeeded" | "incomplete";
  cutoff: string;
  conversationsDeleted: number;
  imagesDeleted: number;
  telemetryDeleted: number;
  errorsDeleted: number;
  chatsWaiting: number;
  photosWaiting: number;
};

/** Chats nobody has used since the cutoff: no message, feedback, report, contact change or staff decision. */
const expired = (cutoff: Date) => {
  const since = sql`${cutoff.toISOString()}::timestamptz at time zone 'UTC'`;
  return sql`c.updated_at < ${since}
    and not exists (select 1 from messages m where m.conversation_id = c.id and m.created_at >= ${since})
    and not exists (select 1 from follow_ups f where f.conversation_id = c.id and f.created_at >= ${since})
    and not exists (select 1 from assessments a where a.conversation_id = c.id and (
      exists (select 1 from answer_reports r where r.assessment_id = a.id and r.created_at >= ${since})
      or exists (select 1 from contact_permissions p where p.assessment_id = a.id and coalesce(p.ended_at, p.agreed_at) >= ${since})
      or exists (select 1 from crop_checks k where k.assessment_id = a.id and k.created_at >= ${since})
      or exists (select 1 from safety_reviews s where s.assessment_id = a.id and s.created_at >= ${since})
      or exists (select 1 from case_updates u where u.assessment_id = a.id and u.created_at >= ${since})))`;
};

/**
 * Delete one batch. The lock and the delete are one statement, and the database
 * checks the date again once it has the lock. A chat in use at that moment is
 * skipped, and one that was just used no longer qualifies.
 */
async function deleteExpired(cutoff: Date): Promise<number> {
  const { rowCount } = await db.execute(sql`
    with old as (
      select c.id from conversations c where ${expired(cutoff)}
      order by c.updated_at limit ${RETENTION_BATCH_SIZE} for update skip locked)
    delete from conversations using old where conversations.id = old.id`);
  return rowCount ?? 0;
}

export async function runRetentionCleanup(
  now: Date = new Date()
): Promise<RetentionSummary> {
  // The function may run for 300 seconds. Leave time to record the result.
  const until = Date.now() + 240_000;
  const days = retentionDaysFromEnv();
  const conversationCutoff = retentionCutoff(now, days.conversations);
  const telemetryCutoff = retentionCutoff(now, days.telemetry);
  const errorCutoff = retentionCutoff(now, days.errors);

  const [run] = await db
    .insert(retentionRuns)
    .values({ status: "running" })
    .returning({ id: retentionRuns.id });

  let imagesDeleted = 0;
  let conversationsDeleted = 0;

  try {
    for (let batch = RETENTION_BATCH_SIZE; batch === RETENTION_BATCH_SIZE && Date.now() < until;) {
      batch = await deleteExpired(conversationCutoff);
      conversationsDeleted += batch;
    }

    await db.execute(sql`
      DELETE FROM assessment_usage WHERE created_at <= now() - interval '24 hours'
        AND (lease_until is null OR lease_until <= now())
    `);
    await db.execute(sql`
      DELETE FROM guest_refusals WHERE day < ${telemetryCutoff.toISOString()}::date
    `);
    await dropOldGuestSlots();
    // These hold an IP address and browser details, so they go as soon as they expire.
    await db.execute(sql`DELETE FROM "session" WHERE "expiresAt" < now()`);
    await db.execute(sql`DELETE FROM activity_events WHERE created_at < now() - interval '365 days'`);
    await db.execute(sql`DELETE FROM account_invitations WHERE sent_at < now() - interval '30 days'`);
    await db.execute(sql`DELETE FROM deletion_log WHERE deleted_at < now() - make_interval(days => ${DELETION_LOG_DAYS}::int)`);
    await db.execute(sql`DELETE FROM enquiries WHERE created_at < now() - interval '365 days'`);
    await db.execute(sql`
      UPDATE enquiries SET rate_key = null
      WHERE rate_key IS NOT NULL AND created_at < now() - interval '1 hour'
    `);
    await db.execute(sql`DELETE FROM question_metrics WHERE asked_at < ${telemetryCutoff.toISOString()}::timestamptz`);
    const telemetry = await db.execute(sql`
      DELETE FROM ai_events WHERE created_at < ${telemetryCutoff.toISOString()}
    `);
    const errors = await db.execute(sql`
      DELETE FROM error_events WHERE created_at < ${errorCutoff.toISOString()}
    `);
    await db.execute(sql`
      DELETE FROM operational_alerts WHERE created_at < ${telemetryCutoff.toISOString()} AND NOT open
    `);

    const telemetryDeleted = telemetry.rowCount ?? 0;
    const errorsDeleted = errors.rowCount ?? 0;

    imagesDeleted = (await clearPhotos({ until })).removed;
    // A chat someone is using right now is not left behind, so locked ones are not counted.
    const { rows: [left] } = await db.execute<{ n: number }>(sql`
      select count(*)::int as n from (select 1 from conversations c where ${expired(conversationCutoff)} for update skip locked) still`);
    const waiting = await photosWaiting();
    const result = {
      status: left.n || waiting.count ? "incomplete" : "succeeded",
      conversationsDeleted, imagesDeleted, telemetryDeleted, errorsDeleted,
      chatsWaiting: left.n, photosWaiting: waiting.count,
    } as const;
    await db.update(retentionRuns).set({ ...result, finishedAt: new Date() }).where(eq(retentionRuns.id, run.id));
    return { cutoff: conversationCutoff.toISOString(), ...result };
  } catch (error) {
    await db
      .update(retentionRuns)
      .set({
        status: "failed",
        conversationsDeleted,
        imagesDeleted,
        finishedAt: new Date(),
        error:
          error instanceof Error
            ? error.message.slice(0, 500)
            : String(error).slice(0, 500),
      })
      .where(eq(retentionRuns.id, run.id));
    throw error;
  }
}
