/**
 * One rolling 24-hour slot per distinct submitted assessment, including
 * provider failures. The independent usage ledger deduplicates retries.
 */

export const DEFAULT_DAILY_ASSESSMENT_LIMIT = 20;
export const ASSESSMENT_WINDOW_MS = 24 * 60 * 60 * 1000;
export const MAX_CONFIGURABLE_LIMIT = 500;

/**
 * Read the limit from `AI_MAX_ASSESSMENTS_PER_DAY`, clamped to a sane range.
 * A missing or malformed value falls back to the default rather than disabling
 * the limit, so a typo cannot silently remove the protection.
 */
export function dailyAssessmentLimit(
  env: Record<string, string | undefined> = process.env
): number {
  const raw = env.AI_MAX_ASSESSMENTS_PER_DAY;
  if (raw === undefined || raw.trim() === "") {
    return DEFAULT_DAILY_ASSESSMENT_LIMIT;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return DEFAULT_DAILY_ASSESSMENT_LIMIT;
  return Math.min(MAX_CONFIGURABLE_LIMIT, Math.max(1, Math.trunc(parsed)));
}

/** Start of the rolling window used by the count query. */
export function assessmentWindowStart(now: number = Date.now()): Date {
  return new Date(now - ASSESSMENT_WINDOW_MS);
}

/** True when the user has used up the allowance for the current window. */
export function isDailyAssessmentLimitReached(
  count: number,
  limit: number
): boolean {
  return count >= limit;
}