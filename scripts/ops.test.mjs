// Tests for the operational modules added to close the engineering gaps.
//
// Run with: npm run test:ops
//
// These are pure, dependency-free modules, so the retry policy, alert
// thresholds, cost maths, retention cutoffs, cron authentication, security
// headers, and consent version check can all be verified without a database,
// a scheduler, or a provider account.

import test from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";

import {
  estimateCostMicroUsd,
  costRatesFromEnv,
  formatMicroUsd,
  DEFAULT_INPUT_COST_PER_MILLION_USD,
  DEFAULT_OUTPUT_COST_PER_MILLION_USD,
} from "../lib/cost.ts";
import {
  ASSESSMENT_JOB_MAX_ATTEMPTS,
  GUEST_ACCESS_HOURS,
  isJobExhausted,
  nextRetryAt,
  nextTryBy,
  RETRY_BATCH,
  retryDelayMs,
  safeJobError,
} from "../lib/jobs.ts";
import { lagosTime } from "../lib/clock.ts";
import { chatReference, isPublicId, readReference } from "../lib/public-id.ts";
import {
  buildAlertWebhookPayload,
  errorRate,
  evaluateAlerts,
} from "../lib/alerts.ts";
import {
  DEFAULT_CONVERSATION_RETENTION_DAYS,
  retentionCutoff,
  retentionDaysFromEnv,
  retentionSummary,
} from "../lib/retention.ts";
import { authorizeCron } from "../lib/cron.ts";
import {
  contentSecurityPolicy,
  securityHeaders,
} from "../lib/security-headers.ts";
import {
  CONSENT_POLICY_VERSION,
  CONSENT_HEADER,
  isAcceptedConsentVersion,
} from "../lib/consent.ts";
import { createConversationSchema } from "../lib/data/validation/chat.ts";

test("cost: estimates per-million input and output rates in micro-USD", () => {
  const cost = estimateCostMicroUsd(1_000_000, 1_000_000, {
    inputPerMillionUsd: 0.3,
    outputPerMillionUsd: 2.5,
  });
  assert.equal(cost, 2_800_000); // $0.30 + $2.50
});

test("cost: invalid token counts contribute zero instead of throwing", () => {
  assert.equal(
    estimateCostMicroUsd(Number.NaN, -50, {
      inputPerMillionUsd: 1,
      outputPerMillionUsd: 1,
    }),
    0
  );
});

test("cost: rates are read from env and fall back on nonsense values", () => {
  const defaults = costRatesFromEnv({});
  assert.equal(defaults.inputPerMillionUsd, DEFAULT_INPUT_COST_PER_MILLION_USD);
  assert.equal(defaults.outputPerMillionUsd, DEFAULT_OUTPUT_COST_PER_MILLION_USD);

  const parsed = costRatesFromEnv({
    GEMINI_INPUT_COST_PER_M_USD: "1.25",
    GEMINI_OUTPUT_COST_PER_M_USD: "6",
  });
  assert.equal(parsed.inputPerMillionUsd, 1.25);
  assert.equal(parsed.outputPerMillionUsd, 6);

  const invalid = costRatesFromEnv({
    GEMINI_INPUT_COST_PER_M_USD: "not-a-number",
    GEMINI_OUTPUT_COST_PER_M_USD: "-2",
  });
  assert.equal(invalid.inputPerMillionUsd, DEFAULT_INPUT_COST_PER_MILLION_USD);
  assert.equal(invalid.outputPerMillionUsd, DEFAULT_OUTPUT_COST_PER_MILLION_USD);
});

test("cost: tiny costs stay visible instead of rounding to $0.00", () => {
  assert.equal(formatMicroUsd(0), "$0.00");
  assert.equal(formatMicroUsd(420), "$0.000420");
  assert.equal(formatMicroUsd(2_500_000), "$2.50");
});

test("jobs: backoff grows, caps, and tolerates garbage attempt counts", () => {
  assert.equal(retryDelayMs(1), 30 * 60_000);
  assert.equal(retryDelayMs(2), 2 * 60 * 60_000);
  assert.equal(retryDelayMs(99), 6 * 60 * 60_000);
  assert.equal(retryDelayMs(0), 30 * 60_000);
});

test("jobs: retry timing and exhaustion follow the configured maximum", () => {
  const now = new Date("2026-11-07T10:00:00.000Z");
  assert.equal(nextRetryAt(now, 1).toISOString(), "2026-11-07T10:30:00.000Z");
  assert.equal(isJobExhausted(ASSESSMENT_JOB_MAX_ATTEMPTS, ASSESSMENT_JOB_MAX_ATTEMPTS), true);
  assert.equal(isJobExhausted(1, ASSESSMENT_JOB_MAX_ATTEMPTS), false);
});

test("jobs: the worker runs every hour, and never more than once a day per schedule", () => {
  const { crons } = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
  const runs = crons.filter(({ path }) => path === "/api/cron/retry-assessments").map(({ schedule }) => schedule);
  assert.deepEqual(runs, Array.from({ length: 24 }, (_, hour) => `0 ${hour} * * *`));
  for (const { schedule } of crons) assert.match(schedule, /^\d+ \d+ \* \* \*$/);
});

test("jobs: every attempt fits in a guest's access, at any minute the host picks", () => {
  const hour = 60 * 60_000;
  const start = Date.parse("2026-11-07T10:00:00.000Z");
  for (let round = 0; round < 2000; round += 1) {
    // One run in each hour. Half the rounds use only the first and last minute.
    const minute = round % 2 ? Math.random : () => (Math.random() < 0.5 ? 0 : 59.9 / 60);
    const runs = Array.from({ length: 40 }, (_, h) => start + (h + minute()) * hour);
    const asked = start + Math.random() * hour;
    let due = asked;
    for (let attempt = 1; attempt <= ASSESSMENT_JOB_MAX_ATTEMPTS; attempt += 1) {
      const run = runs.find((time) => time >= due);
      assert.ok(run <= nextTryBy(new Date(due), new Date(asked), 0).getTime(), "later than the time shown");
      if (attempt === 1) assert.ok(run - asked <= 2 * hour);
      assert.ok(run - asked < GUEST_ACCESS_HOURS * hour);
      due = nextRetryAt(new Date(run), attempt).getTime();
    }
  }
});

test("jobs: a full batch ahead adds an hour to the time shown", () => {
  const now = new Date("2026-11-07T10:20:00.000Z");
  const by = (ahead) => nextTryBy(now, now, ahead).toISOString().slice(11, 16);
  assert.deepEqual([0, RETRY_BATCH - 1, RETRY_BATCH, 2 * RETRY_BATCH].map(by), ["12:00", "12:00", "13:00", "14:00"]);
  assert.equal(nextTryBy(new Date("2026-11-07T14:10:00.000Z"), now, 0).toISOString().slice(11, 16), "16:00");
  assert.equal(nextTryBy(new Date("2026-11-07T01:00:00.000Z"), now, 0).toISOString().slice(11, 16), "12:00");
});

test("clock: times are shown in Nigeria, and say when they are tomorrow", () => {
  const show = (time, now = "2026-11-07T10:00:00Z") => lagosTime(new Date(time), "tomorrow", new Date(now));
  assert.equal(show("2026-11-07T10:05:00Z"), "11:05 am");
  assert.equal(show("2026-11-07T11:00:00Z"), "12:00 pm");
  assert.equal(show("2026-11-07T12:30:00Z"), "1:30 pm");
  assert.equal(show("2026-11-07T23:00:00Z"), "12:00 am tomorrow");
  assert.equal(show("2026-11-08T09:59:00Z"), "10:59 am tomorrow");
  assert.equal(show("2026-11-08T09:59:00Z", "2026-11-07T23:30:00Z"), "10:59 am");
});

test("jobs: provider errors are bounded before storage", () => {
  assert.equal(safeJobError(new Error("  boom  ")), "boom");
  assert.equal(safeJobError(new Error("")), "Assessment failed");
  assert.ok(safeJobError(new Error("x".repeat(5000))).length <= 500);
});

test("alerts: error rate requires a minimum sample size", () => {
  const small = evaluateAlerts({
    windowMinutes: 60,
    totalAssessments: 2,
    errors: 2,
    quotaFailures: 0,
    p95LatencyMs: 100,
    degradedRate: 1,
    errorEvents: 0,
    queuedJobs: 0,
    deadJobs: 0,
  });
  assert.equal(small.length, 0);
});

test("alerts: error-rate, latency, quota, and error-spike thresholds fire", () => {
  const alerts = evaluateAlerts({
    windowMinutes: 60,
    totalAssessments: 10,
    errors: 3,
    quotaFailures: 3,
    p95LatencyMs: 60_000,
    degradedRate: 0.5,
    errorEvents: 12,
    queuedJobs: 10,
    deadJobs: 1,
  });
  const keys = alerts.map((alert) => alert.key).sort();
  assert.deepEqual(keys, [
    "assessment_error_rate",
    "assessment_p95_latency",
    "assessment_queue_backlog",
    "assessment_queue_dead",
    "provider_quota_failures",
    "server_error_spike",
  ]);
  assert.equal(errorRate({ totalAssessments: 10, errors: 3 }), 0.3);
});

test("alerts: a missed or broken schedule is reported, and a late start is not", () => {
  const quiet = { windowMinutes: 60, totalAssessments: 0, errors: 0, quotaFailures: 0, p95LatencyMs: 0, degradedRate: 0, errorEvents: 0, queuedJobs: 0, deadJobs: 0 };
  const keys = (...schedules) => evaluateAlerts({ ...quiet, schedules }).map(({ key }) => key);
  assert.deepEqual(keys(), []);
  assert.deepEqual(keys({ job: "retry", hours: 2, ok: true }, { job: "health", hours: 25, ok: true }), []);
  assert.deepEqual(keys({ job: "retry", hours: 3, ok: true }), ["schedule_retry"]);
  assert.deepEqual(keys({ job: "health", hours: 30, ok: true }), ["schedule_health"]);
  assert.deepEqual(keys({ job: "retry", hours: 0, ok: false }), ["schedule_retry"]);
  // A run in progress has not failed.
  assert.deepEqual(keys({ job: "retry", hours: 0, ok: null }), []);
  // Questions left waiting, unless staff paused answers on purpose.
  const late = (extra) => evaluateAlerts({ ...quiet, lateJobs: 2, ...extra }).map(({ key }) => key);
  assert.deepEqual(late({}), ["assessment_queue_delay"]);
  assert.deepEqual(late({ pausedMinutes: 500 }), ["answers_paused"]);
});

test("alerts: webhook payload names the severity and metric", () => {
  const alerts = [
    {
      key: "assessment_error_rate",
      severity: "critical",
      metric: "assessment_error_rate",
      value: "30%",
      threshold: ">= 20%",
      message: "Error rate is high.",
    },
  ];
  const payload = buildAlertWebhookPayload(alerts, {
    windowMinutes: 60,
    totalAssessments: 10,
    errors: 3,
    quotaFailures: 0,
    p95LatencyMs: 1000,
    degradedRate: 0.3,
    errorEvents: 0,
    queuedJobs: 0,
    deadJobs: 0,
  });
  assert.match(String(payload.text), /CRITICAL: assessment_error_rate/);
  assert.deepEqual(payload.alerts, alerts);
});

test("retention: cutoffs are exact and invalid days fall back", () => {
  const now = new Date("2026-11-07T00:00:00.000Z");
  assert.equal(
    retentionCutoff(now, 10).toISOString(),
    "2026-10-28T00:00:00.000Z"
  );
  assert.equal(
    retentionDaysFromEnv({}).conversations,
    DEFAULT_CONVERSATION_RETENTION_DAYS
  );
  assert.equal(
    retentionDaysFromEnv({ RETENTION_CONVERSATION_DAYS: "-4" }).conversations,
    DEFAULT_CONVERSATION_RETENTION_DAYS
  );
  assert.equal(
    retentionDaysFromEnv({ RETENTION_CONVERSATION_DAYS: "30" }).conversations,
    30
  );
});

test("retention: the published summary uses the configured values", () => {
  const summary = retentionSummary({
    RETENTION_CONVERSATION_DAYS: "30",
    RETENTION_TELEMETRY_DAYS: "90",
    RETENTION_ERROR_DAYS: "7",
  });
  assert.match(summary, /deleted 30 days/);
  assert.match(summary, /90 days/);
  assert.match(summary, /7 days/);
});

test("cron: a missing secret disables rather than opens the endpoint", () => {
  assert.deepEqual(authorizeCron("Bearer anything", ""), {
    ok: false,
    status: 503,
    message:
      "Scheduled operations are disabled because CRON_SECRET is not configured.",
  });
});

test("cron: only the exact bearer secret is accepted", () => {
  assert.deepEqual(authorizeCron("Bearer secret", "secret"), { ok: true });
  assert.equal(authorizeCron("Bearer nope", "secret").status, 401);
  assert.equal(authorizeCron(null, "secret").status, 401);
  assert.equal(authorizeCron("Basic secret", "secret").status, 401);
  assert.equal(authorizeCron("Bearer secret", "secret-longer").status, 401);
});

test("headers: production policy locks origins and adds HSTS", () => {
  const csp = contentSecurityPolicy(false);
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /upgrade-insecure-requests/);
  assert.doesNotMatch(csp, /unsafe-eval/);

  const headers = securityHeaders(false);
  const byKey = Object.fromEntries(headers.map((h) => [h.key, h.value]));
  assert.match(byKey["Strict-Transport-Security"], /max-age=63072000/);
  assert.equal(byKey["X-Frame-Options"], "DENY");
  assert.equal(byKey["X-Content-Type-Options"], "nosniff");
  assert.match(byKey["Permissions-Policy"], /geolocation=\(\)/);
});

test("headers: development keeps eval and skips HSTS", () => {
  assert.match(contentSecurityPolicy(true), /unsafe-eval/);
  const keys = securityHeaders(true).map((header) => header.key);
  assert.ok(!keys.includes("Strict-Transport-Security"));
});

test("conversations: any plant name is accepted, empty is rejected", () => {
  assert.equal(createConversationSchema.parse({}).crop, "plant");
  for (const crop of ["tomato", "maize", "mango tree", "beans"]) {
    assert.equal(createConversationSchema.parse({ crop }).crop, crop);
  }
  assert.throws(() => createConversationSchema.parse({ crop: "   " }));
});

test("consent: only the current policy version is accepted", () => {
  assert.equal(CONSENT_HEADER, "x-farmhack-consent");
  assert.equal(isAcceptedConsentVersion(CONSENT_POLICY_VERSION), true);
  assert.equal(isAcceptedConsentVersion("2020-01-01"), false);
  assert.equal(isAcceptedConsentVersion(undefined), false);
  assert.equal(isAcceptedConsentVersion(null), false);
});

test("stalled workers or a queue older than one daily cycle trigger a delay alert", () => {
  const healthy = {
    windowMinutes: 60, totalAssessments: 1, errors: 0, quotaFailures: 0,
    p95LatencyMs: 5, degradedRate: 0, errorEvents: 0, queuedJobs: 1, deadJobs: 0,
  };
  assert.equal(evaluateAlerts(healthy).length, 0);
  for (const issue of [{stalledJobs:1}, {oldestJobMinutes:1501}]) {
    assert.ok(evaluateAlerts({...healthy, ...issue}).some(alert => alert.key === "assessment_queue_delay"));
  }
});

test("overdue reviews raise one alert, critical only when an urgent case is late", () => {
  const quiet = {
    windowMinutes: 60, totalAssessments: 0, errors: 0, quotaFailures: 0, p95LatencyMs: 0,
    degradedRate: 0, errorEvents: 0, queuedJobs: 0, deadJobs: 0,
  };
  const alert = (total, urgent) => evaluateAlerts({ ...quiet, overdueReviews: { total, urgent, unassigned: 1 } })
    .map(({ key, severity }) => [key, severity]);
  assert.deepEqual(alert(0, 0), []);
  assert.deepEqual(alert(2, 0), [["reviews_overdue", "warning"]]);
  assert.deepEqual(alert(2, 1), [["reviews_overdue", "critical"]]);
});

test("alerts: a cleanup that failed, stopped or never came is reported, and so are stuck photo files", () => {
  const quiet = { windowMinutes: 60, totalAssessments: 0, errors: 0, quotaFailures: 0, p95LatencyMs: 0, degradedRate: 0, errorEvents: 0, queuedJobs: 0, deadJobs: 0 };
  const keys = (extra) => evaluateAlerts({ ...quiet, ...extra }).map(({ key }) => key);
  const cleanup = (status, hours, chats = 0) => keys({ cleanup: { status, hours, chats } });
  assert.deepEqual(keys({}), []);
  assert.deepEqual(keys({ cleanup: null, photosWaiting: { count: 0, hours: null } }), []);
  assert.deepEqual(cleanup("succeeded", 1), []);
  assert.deepEqual(cleanup("running", 0), []);
  assert.deepEqual(cleanup("succeeded", 30), ["cleanup_failed"]);
  assert.deepEqual(cleanup("running", 1), ["cleanup_failed"]);
  assert.deepEqual(cleanup("failed", 1), ["cleanup_failed"]);
  assert.deepEqual(cleanup("incomplete", 1, 4), ["cleanup_incomplete"]);
  // One slow file is normal. A day is not.
  assert.deepEqual(keys({ photosWaiting: { count: 1, hours: 3 } }), []);
  assert.deepEqual(keys({ photosWaiting: { count: 1, hours: 24 } }), ["photos_not_deleted"]);
});

test("public ids: only a whole id is accepted, and a reference can be typed loosely", () => {
  const id = "a1b2c3d4-0000-4000-8000-00000000000f";
  assert.equal(isPublicId(id), true);
  for (const bad of ["27", 27, "", null, undefined, id.toUpperCase(), `${id} `, `${id}x`, "a1b2c3d4", ["x"], `${id}' or 1=1`]) assert.equal(isPublicId(bad), false, String(bad));
  assert.equal(chatReference(id), "A1B2-C3D4");
  for (const typed of ["A1B2-C3D4", "a1b2c3d4", " a1b2 c3d4 ", "a1b2%20c3d4"]) assert.equal(readReference(typed), "a1b2c3d4");
  for (const bad of ["27", "A1B2", "A1B2-C3DZ", id]) assert.equal(readReference(bad), null, bad);
});

test("the documents name every table and every page", () => {
  const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const tables = [...read("lib/data/dal/schema.ts").matchAll(/pgTable\("(\w+)"/g)].map(([, name]) => name);
  assert.ok(tables.length > 30);
  const architecture = read("docs/architecture.md");
  assert.deepEqual(tables.filter((name) => !architecture.includes(`\`${name}\``)), []);
  const walk = (folder) => readdirSync(new URL(`../${folder}`, import.meta.url), { withFileTypes: true })
    .flatMap((entry) => entry.isDirectory() ? walk(`${folder}/${entry.name}`) : /^(page\.tsx|route\.ts)$/.test(entry.name) ? [folder] : []);
  const pages = walk("app").map((folder) => folder.replace(/^app/, "").replace(/\/\([^)]*\)/, "") || "/").filter((page) => !page.startsWith("/api"));
  const requirements = read("PDR.md");
  assert.deepEqual(pages.filter((page) => !requirements.includes(`\`${page}\``)), []);
});
