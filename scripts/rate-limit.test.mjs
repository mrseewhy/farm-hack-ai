// Tests for the per-user AI assessment limit policy.
//
// Run with: npm run test:rate-limit
//
// The policy is deliberately tiny but security-relevant: a malformed env value
// must never disable the limit, and the boundary must be inclusive.

import test from "node:test";
import assert from "node:assert/strict";

import {
  ASSESSMENT_WINDOW_MS,
  DEFAULT_DAILY_ASSESSMENT_LIMIT,
  MAX_CONFIGURABLE_LIMIT,
  assessmentWindowStart,
  dailyAssessmentLimit,
  isDailyAssessmentLimitReached,
} from "../lib/rate-limit.ts";

test("the default limit applies when the env var is absent or blank", () => {
  assert.equal(dailyAssessmentLimit({}), DEFAULT_DAILY_ASSESSMENT_LIMIT);
  assert.equal(
    dailyAssessmentLimit({ AI_MAX_ASSESSMENTS_PER_DAY: "   " }),
    DEFAULT_DAILY_ASSESSMENT_LIMIT
  );
});

test("a valid env override is used", () => {
  assert.equal(
    dailyAssessmentLimit({ AI_MAX_ASSESSMENTS_PER_DAY: "5" }),
    5
  );
});

test("malformed, zero, negative, and oversized values are clamped", () => {
  assert.equal(
    dailyAssessmentLimit({ AI_MAX_ASSESSMENTS_PER_DAY: "not-a-number" }),
    DEFAULT_DAILY_ASSESSMENT_LIMIT
  );
  assert.equal(
    dailyAssessmentLimit({ AI_MAX_ASSESSMENTS_PER_DAY: "0" }),
    1
  );
  assert.equal(
    dailyAssessmentLimit({ AI_MAX_ASSESSMENTS_PER_DAY: "-10" }),
    1
  );
  assert.equal(
    dailyAssessmentLimit({ AI_MAX_ASSESSMENTS_PER_DAY: "999999" }),
    MAX_CONFIGURABLE_LIMIT
  );
});

test("the limit is reached at the boundary, not below it", () => {
  assert.equal(isDailyAssessmentLimitReached(4, 5), false);
  assert.equal(isDailyAssessmentLimitReached(5, 5), true);
  assert.equal(isDailyAssessmentLimitReached(6, 5), true);
});

test("the rolling window starts exactly 24 hours before now", () => {
  const now = Date.UTC(2026, 10, 7, 12, 0, 0);
  assert.equal(
    assessmentWindowStart(now).getTime(),
    now - ASSESSMENT_WINDOW_MS
  );
});
import { guestIp } from "../lib/guest-ip.ts";

test("guest IP comes only from the configured edge, never a forwarded chain", () => {
  const headers = new Headers({
    "x-forwarded-for": "192.0.2.11",
    "x-vercel-forwarded-for": "192.0.2.12",
    "x-real-ip": "192.0.2.13",
  });
  assert.equal(guestIp(headers, { NODE_ENV: "production" }), null);
  assert.equal(guestIp(headers, { VERCEL: "1" }), "192.0.2.12");
  assert.equal(guestIp(headers, { FARMHACK_TRUSTED_IP_HEADER: "x-real-ip" }), "192.0.2.13");
  headers.set("x-vercel-forwarded-for", "192.0.2.3, 192.0.2.12");
  assert.equal(guestIp(headers, { VERCEL: "1" }), null);
  headers.delete("x-vercel-forwarded-for");
  assert.equal(guestIp(headers, { VERCEL: "1" }), null);
});

test("canonical guest IP collapses mapped IPv4 and rejects invalid addresses", () => {
  const read = value => guestIp(new Headers({ "x-forwarded-for": value }), { NODE_ENV: "development" });
  assert.equal(read("::ffff:192.0.2.1"), "192.0.2.1");
  assert.equal(read("::ffff:c000:201"), "192.0.2.1");
  assert.equal(read("2001:DB8:0:0:0:0:0:1"), "2001:db8::1");
  for (const input of ["unknown", "", "10.0.0.1:1234", "fe80::1%eth0", "10.0.0.1/8"]) {
    assert.equal(read(input), null);
  }
});
