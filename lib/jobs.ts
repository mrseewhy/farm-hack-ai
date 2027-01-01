/**
 * Retry-later policy for failed assessments.
 *
 * Kept dependency-free so the queue policy can be unit-tested without a
 * database. The worker stores `attempts` as the number of claims already made,
 * so the delay after the first failure is the first entry below.
 */

export const ASSESSMENT_JOB_MAX_ATTEMPTS = 5;

/** A guest can open their chat for this long. After it, nobody can read a late answer. */
export const GUEST_ACCESS_HOURS = 24;

/** The first try and every retry, whoever starts it. After this a question is closed. */
export const MAX_AI_ATTEMPTS = 1 + ASSESSMENT_JOB_MAX_ATTEMPTS;

/** A set-up fault is not a failed try. Wait this long for it to be fixed. */
export const CONFIG_WAIT_HOURS = 24;

/** Retries a farmer or guest may use by pressing Retry. The rest are kept for the worker. */
export const MANUAL_ATTEMPTS = 3;

/** The browser asks first. After this the worker may take a question it left behind. */
export const HANDOVER_MINUTES = 3;

/** Jobs one worker run may take, and how many it works on at a time. */
export const RETRY_BATCH = 10;
export const RETRY_LANES = 3;

/**
 * Wait after each failed attempt: 30 min, 2 h, 4 h, 6 h. The worker runs once in
 * every hour, at any minute, so each attempt can start almost two hours after it
 * is due. Even then all five attempts fit within a guest's 24 hours.
 */
const HOUR_MS = 60 * 60_000;
const RETRY_DELAYS_MS = [HOUR_MS / 2, 2 * HOUR_MS, 4 * HOUR_MS, 6 * HOUR_MS];

/**
 * The time by which the worker should have tried a waiting job. The run for the
 * current hour may already have happened, so this is the end of the next hour,
 * plus one hour for each full batch ahead of it.
 */
export function nextTryBy(availableAt: Date, now: Date, ahead: number): Date {
  const due = Math.max(availableAt.getTime(), now.getTime());
  return new Date((Math.floor(due / HOUR_MS) + 2 + Math.floor(ahead / RETRY_BATCH)) * HOUR_MS);
}

export function retryDelayMs(attempts: number): number {
  const index = Math.max(0, Math.trunc(attempts) - 1);
  return RETRY_DELAYS_MS[Math.min(index, RETRY_DELAYS_MS.length - 1)];
}

export function nextRetryAt(now: Date, attempts: number): Date {
  return new Date(now.getTime() + retryDelayMs(attempts));
}

export function isJobExhausted(attempts: number, maxAttempts: number): boolean {
  return attempts >= Math.max(1, Math.trunc(maxAttempts));
}

/** Bound provider error text before it is written to a job row. */
export function safeJobError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.trim().slice(0, 500) || "Assessment failed";
}
