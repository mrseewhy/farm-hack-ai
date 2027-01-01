/**
 * Operational alert rules.
 *
 * Pure functions only: the cron route gathers the snapshot, this module decides
 * whether a human should be paged, and delivery lives in the route. Keeping the
 * thresholds here makes them reviewable and unit-testable instead of buried in
 * a dashboard query.
 */

export type AlertSnapshot = {
  windowMinutes: number;
  totalAssessments: number;
  errors: number;
  quotaFailures: number;
  /** Google refused the key, billing or model name. */
  configFailures?: number;
  p95LatencyMs: number;
  degradedRate: number;
  errorEvents: number;
  queuedJobs: number;
  deadJobs: number;
  stalledJobs?: number;
  oldestJobMinutes?: number;
  /** Questions that were due for another try three hours ago or more. */
  lateJobs?: number;
  /** Scheduled jobs that missed a run or failed, with hours since the last good start. */
  schedules?: Array<{ job: string; hours: number; ok: boolean | null }>;
  /** The latest daily cleanup, or null before the first one. */
  cleanup?: { status: string; hours: number; chats: number } | null;
  /** Photo files storage has not deleted yet, and the age of the oldest. */
  photosWaiting?: { count: number; hours: number | null };
  /** How long staff have paused AI answers, or null. */
  pausedMinutes?: number | null;
  /** Enquiries with no first reply in time, and planned steps that are past their day. */
  enquiries?: { late: number; due: number };
  /** Counts only. An alert never carries farmer text or staff names. */
  overdueReviews?: { total: number; urgent: number; unassigned: number };
};

export type OperationalAlert = {
  key: string;
  severity: "warning" | "critical";
  metric: string;
  value: string;
  threshold: string;
  message: string;
};

export const ALERT_THRESHOLDS = {
  /** Minimum sample size before rate alerts fire. */
  minimumAssessments: 5,
  errorRate: 0.2,
  p95LatencyMs: 45_000,
  quotaFailures: 3,
  degradedRate: 0.5,
  errorEvents: 10,
  queuedJobs: 10,
  deadJobs: 1,
} as const;

/** Times allow for Vercel starting a job at any minute of its hour. */
export const SCHEDULES = {
  retry: { label: "hourly job", everyHours: 1, lateAfterHours: 3 },
  retention: { label: "daily cleanup", everyHours: 24, lateAfterHours: 30 },
  health: { label: "daily health check", everyHours: 24, lateAfterHours: 30 },
} as const;
export type ScheduledJob = keyof typeof SCHEDULES;

export function errorRate(snapshot: Pick<AlertSnapshot, "totalAssessments" | "errors">): number {
  return snapshot.totalAssessments > 0
    ? snapshot.errors / snapshot.totalAssessments
    : 0;
}

export function evaluateAlerts(snapshot: AlertSnapshot): OperationalAlert[] {
  const alerts: OperationalAlert[] = [];
  const window = `${snapshot.windowMinutes}m`;
  const enoughSamples =
    snapshot.totalAssessments >= ALERT_THRESHOLDS.minimumAssessments;
  const rate = errorRate(snapshot);

  if (enoughSamples && rate >= ALERT_THRESHOLDS.errorRate) {
    alerts.push({
      key: "assessment_error_rate",
      severity: "critical",
      metric: "assessment_error_rate",
      value: `${Math.round(rate * 100)}%`,
      threshold: `>= ${Math.round(ALERT_THRESHOLDS.errorRate * 100)}%`,
      message: `Assessment error rate is ${Math.round(rate * 100)}% over the last ${window} (${snapshot.errors}/${snapshot.totalAssessments}).`,
    });
  }

  if (enoughSamples && snapshot.p95LatencyMs >= ALERT_THRESHOLDS.p95LatencyMs) {
    alerts.push({
      key: "assessment_p95_latency",
      severity: "warning",
      metric: "assessment_p95_latency_ms",
      value: `${snapshot.p95LatencyMs} ms`,
      threshold: `>= ${ALERT_THRESHOLDS.p95LatencyMs} ms`,
      message: `p95 assessment latency is ${snapshot.p95LatencyMs} ms over the last ${window}.`,
    });
  }

  if (snapshot.configFailures) {
    alerts.push({
      key: "ai_setup",
      severity: "critical",
      metric: "ai_setup_failures",
      value: String(snapshot.configFailures),
      threshold: ">= 1",
      message: `Google refused ${snapshot.configFailures} assessment(s) in the last ${window} because of the set-up. Check the Gemini key, its billing and the model names. Questions wait up to 24 hours for a fix.`,
    });
  }

  if (snapshot.quotaFailures >= ALERT_THRESHOLDS.quotaFailures) {
    alerts.push({
      key: "provider_quota_failures",
      severity: "critical",
      metric: "provider_quota_failures",
      value: String(snapshot.quotaFailures),
      threshold: `>= ${ALERT_THRESHOLDS.quotaFailures}`,
      message: `${snapshot.quotaFailures} provider quota/rate-limit failures were recorded in the last ${window}.`,
    });
  } else if (
    enoughSamples &&
    snapshot.degradedRate >= ALERT_THRESHOLDS.degradedRate
  ) {
    alerts.push({
      key: "assessment_degraded_rate",
      severity: "warning",
      metric: "assessment_degraded_rate",
      value: `${Math.round(snapshot.degradedRate * 100)}%`,
      threshold: `>= ${Math.round(ALERT_THRESHOLDS.degradedRate * 100)}%`,
      message: `${Math.round(snapshot.degradedRate * 100)}% of assessments needed a fallback or failed in the last ${window}.`,
    });
  }

  if (snapshot.errorEvents >= ALERT_THRESHOLDS.errorEvents) {
    alerts.push({
      key: "server_error_spike",
      severity: "critical",
      metric: "server_error_events",
      value: String(snapshot.errorEvents),
      threshold: `>= ${ALERT_THRESHOLDS.errorEvents}`,
      message: `${snapshot.errorEvents} server errors were captured in the last ${window}.`,
    });
  }

  if (snapshot.queuedJobs >= ALERT_THRESHOLDS.queuedJobs) {
    alerts.push({
      key: "assessment_queue_backlog",
      severity: "warning",
      metric: "assessment_queue_depth",
      value: String(snapshot.queuedJobs),
      threshold: `>= ${ALERT_THRESHOLDS.queuedJobs}`,
      message: `${snapshot.queuedJobs} assessments are waiting for a retry.`,
    });
  }

  if (snapshot.deadJobs >= ALERT_THRESHOLDS.deadJobs) {
    alerts.push({
      key: "assessment_queue_dead",
      severity: "critical",
      metric: "assessment_queue_dead",
      value: String(snapshot.deadJobs),
      threshold: `>= ${ALERT_THRESHOLDS.deadJobs}`,
      message: `${snapshot.deadJobs} question(s) ran out of tries in the last ${window}. Those people have no answer.`,
    });
  }

  for (const { job, hours, ok } of snapshot.schedules ?? []) {
    // The cleanup keeps its own record, and has its own alert below.
    if (job === "retention" || !(job in SCHEDULES)) continue;
    const late = hours >= SCHEDULES[job as keyof typeof SCHEDULES]?.lateAfterHours;
    if (!late && ok !== false) continue;
    const { label } = SCHEDULES[job as keyof typeof SCHEDULES];
    alerts.push({
      key: `schedule_${job}`,
      severity: "critical",
      metric: `schedule_${job}_hours`,
      value: String(hours),
      threshold: late ? `every ${SCHEDULES[job as keyof typeof SCHEDULES].everyHours}h` : "a run without errors",
      message: late
        ? `The ${label} has not run for ${hours} hour(s). Check Cron Jobs in Vercel.`
        : `The last ${label} stopped with an error. Check the Vercel logs.`,
    });
  }

  if ((snapshot.stalledJobs ?? 0) > 0 || (snapshot.oldestJobMinutes ?? 0) > 1500 || ((snapshot.lateJobs ?? 0) > 0 && snapshot.pausedMinutes == null)) {
    alerts.push({
      key: "assessment_queue_delay",
      severity: "warning",
      metric: "oldest_job_minutes",
      value: String(snapshot.oldestJobMinutes ?? 0),
      threshold: "expired lease, 3 hours late or over 25 hours old",
      message: `Oldest job is ${snapshot.oldestJobMinutes ?? 0} minutes old. Expired leases: ${snapshot.stalledJobs ?? 0}. More than 3 hours late: ${snapshot.lateJobs ?? 0}.`,
    });
  }

  if (snapshot.pausedMinutes != null) {
    alerts.push({
      key: "answers_paused",
      severity: "critical",
      metric: "answers_paused_minutes",
      value: String(snapshot.pausedMinutes),
      threshold: "paused",
      message: `AI answers have been paused by staff for ${snapshot.pausedMinutes} minute(s). Farmers cannot get new answers.`,
    });
  }

  const { cleanup, photosWaiting: photos } = snapshot;
  // It runs once a day. One still "running" after an hour was cut off.
  if (cleanup && (cleanup.status === "failed" || cleanup.hours >= 30 || (cleanup.status === "running" && cleanup.hours >= 1))) {
    alerts.push({
      key: "cleanup_failed",
      severity: "critical",
      metric: "cleanup_age_hours",
      value: String(cleanup.hours),
      threshold: "a finished run each day",
      message: `The daily cleanup has not finished. Its last run started ${cleanup.hours} hour(s) ago and is marked "${cleanup.status}". Old data may be kept for too long.`,
    });
  } else if (cleanup && cleanup.chats > 0) {
    alerts.push({
      key: "cleanup_incomplete",
      severity: "warning",
      metric: "expired_chats",
      value: String(cleanup.chats),
      threshold: ">= 1",
      message: `The daily cleanup left ${cleanup.chats} expired chat(s). It tries again tomorrow.`,
    });
  }
  if (photos && photos.count > 0 && (photos.hours ?? 0) >= 24) {
    alerts.push({
      key: "photos_not_deleted",
      severity: "critical",
      metric: "photo_files_waiting",
      value: String(photos.count),
      threshold: "24 hours",
      message: `${photos.count} photo file(s) could not be deleted from storage. The oldest has waited ${photos.hours} hour(s). Check the Cloudinary account.`,
    });
  }

  const { late = 0, due = 0 } = snapshot.enquiries ?? {};
  if (late + due > 0) {
    alerts.push({
      key: "enquiries_late",
      severity: "warning",
      metric: "enquiries_late",
      value: String(late + due),
      threshold: ">= 1",
      message: `${late} enquiries have had no reply for two days, and ${due} next steps are overdue.`,
    });
  }

  const overdue = snapshot.overdueReviews;
  if (overdue && overdue.total > 0) {
    alerts.push({
      key: "reviews_overdue",
      severity: overdue.urgent > 0 ? "critical" : "warning",
      metric: "reviews_overdue",
      value: String(overdue.total),
      threshold: ">= 1",
      message: `${overdue.total} safety review(s) are overdue: ${overdue.urgent} urgent, ${overdue.unassigned} with no reviewer.`,
    });
  }
  return alerts;
}

/** Slack-compatible payload with structured fields for any webhook consumer. */
export function buildAlertWebhookPayload(
  alerts: OperationalAlert[],
  snapshot: AlertSnapshot
): Record<string, unknown> {
  const header =
    alerts.length === 1
      ? `[Vunata] ${alerts[0].severity.toUpperCase()}: ${alerts[0].metric}`
      : `[Vunata] ${alerts.length} operational alerts`;
  const lines = alerts.map(
    (alert) => `• *${alert.severity}* ${alert.message}`
  );

  return {
    text: [header, ...lines].join("\n"),
    alerts,
    snapshot,
  };
}
