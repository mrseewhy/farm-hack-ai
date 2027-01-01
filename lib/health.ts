import { db } from "@/lib/data/dal";
import { sql } from "drizzle-orm";
import { photosWaiting } from "@/lib/data/photo-deletion";
import { countCases } from "@/lib/data/review-cases";
import type { AlertSnapshot } from "@/lib/alerts";
import { REPLY_HOURS } from "@/lib/enquiries";
import { lastRuns } from "@/lib/scheduled";

/**
 * Operational snapshot for alerting. Aggregates are computed in Postgres so
 * the health check stays cheap as telemetry grows. Only metadata-only tables
 * are read.
 */
export async function getOperationalSnapshot(
  windowMinutes = 60
): Promise<AlertSnapshot> {
  const safeWindow = Number.isFinite(windowMinutes)
    ? Math.min(25 * 60, Math.max(5, Math.trunc(windowMinutes)))
    : 60;

  const ai = await db.execute(sql`
    SELECT
      count(*)::int AS total_assessments,
      count(*) FILTER (WHERE outcome = 'error')::int AS errors,
      count(*) FILTER (
        WHERE failure_kind = 'quota'
      )::int AS quota_failures,
      count(*) FILTER (WHERE failure_kind = 'config')::int AS config_failures,
      coalesce(
        percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms),
        0
      )::int AS p95_latency_ms,
      count(*) FILTER (
        WHERE outcome IN ('fallback', 'error')
      )::int AS degraded
    FROM ai_events
    WHERE created_at >= (now() at time zone 'UTC') - make_interval(mins => ${safeWindow})
  `);

  const aiRow = (ai.rows[0] ?? {}) as Record<string, unknown>;
  const total = Number(aiRow.total_assessments ?? 0);
  const degraded = Number(aiRow.degraded ?? 0);

  const errors = await db.execute(sql`
    SELECT count(*)::int AS count
    FROM error_events
    WHERE created_at >= (now() at time zone 'UTC') - make_interval(mins => ${safeWindow})
  `);

  const jobs = await db.execute(sql`
    SELECT
      count(*) FILTER (WHERE status = 'queued')::int AS queued,
      count(*) FILTER (WHERE status = 'dead' AND completed_at >= (now() at time zone 'UTC') - make_interval(mins => ${safeWindow}))::int AS dead,
      count(*) FILTER (WHERE status = 'queued' AND available_at < (now() at time zone 'UTC') - interval '3 hours')::int AS late,
      count(*) FILTER (WHERE status = 'running' AND updated_at < (now() at time zone 'UTC') - interval '4 minutes')::int AS stalled,
      coalesce(extract(epoch from ((now() at time zone 'UTC') - min(created_at)
        filter (where status in ('queued', 'running')))) / 60, 0)::int AS oldest
    FROM assessment_jobs
  `);

  const cases = await countCases();
  const pause = await db.execute<{ minutes: number }>(sql`
    select (extract(epoch from now() - paused_at) / 60)::int as minutes from answer_pauses where resumed_at is null`);

  const { rows: [cleanup] } = await db.execute<{ status: string; hours: number; chats: number }>(sql`
    select status, chats_waiting as chats, floor(extract(epoch from (now() at time zone 'UTC') - created_at) / 3600)::int as hours
    from retention_runs order by id desc limit 1`);

  const { rows: [enquiries] } = await db.execute<{ late: number; due: number }>(sql`
    select count(*) filter (where e.status = 'new' and e.created_at < now() - make_interval(hours => ${REPLY_HOURS}::int))::int as late,
      count(*) filter (where e.status <> 'resolved' and p.next_on < (now() at time zone 'Africa/Lagos')::date)::int as due
    from enquiries e left join enquiry_plans p on p.enquiry_id = e.id`);

  const jobRow = (jobs.rows[0] ?? {}) as Record<string, unknown>;

  return {
    windowMinutes: safeWindow,
    totalAssessments: total,
    errors: Number(aiRow.errors ?? 0),
    quotaFailures: Number(aiRow.quota_failures ?? 0),
    configFailures: Number(aiRow.config_failures ?? 0),
    p95LatencyMs: Number(aiRow.p95_latency_ms ?? 0),
    degradedRate: total > 0 ? degraded / total : 0,
    errorEvents: Number(errors.rows[0]?.count ?? 0),
    queuedJobs: Number(jobRow.queued ?? 0),
    deadJobs: Number(jobRow.dead ?? 0),
    stalledJobs: Number(jobRow.stalled ?? 0),
    oldestJobMinutes: Number(jobRow.oldest ?? 0),
    lateJobs: Number(jobRow.late ?? 0),
    schedules: await lastRuns(),
    cleanup: cleanup ?? null,
    enquiries,
    photosWaiting: await photosWaiting(),
    pausedMinutes: pause.rows[0]?.minutes ?? null,
    overdueReviews: { total: cases.overdue, urgent: cases.urgentOverdue, unassigned: cases.unassignedOverdue },
  };
}
