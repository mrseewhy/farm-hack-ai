/**
 * How staff cases are ranked and timed.
 *
 * No runtime imports, so tests, server code and client components share it.
 * The database query that applies these rules is lib/data/review-cases.ts.
 */

export const PRIORITIES = ["Urgent", "High", "Routine"] as const;

/** Hours staff have to decide a case, by priority. Agree these with reviewers. */
export const DUE_HOURS = [24, 72, 168] as const;

/** One in this many low-uncertainty answers gets a routine check. */
export const SAMPLE_EVERY = 10;

/** Failed attempts to reach a farmer before a case may close without them. Agree this with reviewers. */
export const CONTACT_ATTEMPTS = 3;

/** The furthest ahead a case may be put off. */
export const MAX_CHECK_DAYS = 30;

/** Why an answer is in the queue, and its priority as an index of PRIORITIES. */
export const REASONS = {
  harmful: { priority: 0, label: "Farmer says it could be harmful" },
  worse: { priority: 0, label: "Farmer says the crop got worse" },
  spreading: { priority: 0, label: "Farmer says it is spreading" },
  undelivered: { priority: 0, label: "Farmer has not confirmed the withdrawal" },
  high: { priority: 1, label: "High uncertainty" },
  concern: { priority: 1, label: "Farmer concern" },
  restore: { priority: 1, label: "Asked to restore withdrawn advice" },
  feedback: { priority: 1, label: "Advice did not help" },
  follow_up: { priority: 1, label: "Follow-up not finished" },
  medium: { priority: 2, label: "Medium uncertainty" },
  sample: { priority: 2, label: "Low-uncertainty check" },
} as const;
export type Reason = keyof typeof REASONS;

/** Lowercase without accents, so words match however they were typed. */
export const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
  .replace(/ɗ/g, "d").replace(/’/g, "'");

// Farmers often type without tone marks, so match with them removed. The
// Yoruba, Hausa and Igbo words are drafts and need a fluent speaker.
const SPREAD = [
  /\bspread(s|ing)\b(?! (the |some |my )?(manure|fertili[sz]er|compost|mulch|ash|lime)\b)/,
  /\b(dey|has|have|had|don|did) spread\b(?! (the |some |my )?(manure|fertili[sz]er|compost|mulch|ash|lime)\b)/,
  /\bspread (fast|quickly|rapidly|everywhere|to|across|all over|through)\b/,
  /\b(tan|ran) (ka|kale|kaakiri)\b/, // Yoruba
  /\b(yadu|yaduwa|bazu|bazuwa)\b/, // Hausa
  /\b(agbasa|gbasaa)\b/, // Igbo. "gbasara" means "about", so it is left out.
];
const NOT_SPREAD = /\b(not|no|never|without|stopped|no longer|isn't|aren't|hasn't|haven't|didn't) (been |yet |dey )?spread(ing|s)?\b/g;

/** True when a farmer says the problem is spreading. A wrong yes costs one early check. */
export function describesSpread(text: string): boolean {
  const words = plain(text).replace(NOT_SPREAD, "");
  return SPREAD.some((pattern) => pattern.test(words));
}

/** "45 minutes", "5 hours", "3 days". */
export function duration(minutes: number): string {
  const total = Math.max(1, Math.round(Math.abs(minutes)));
  const [count, unit] = total < 60 ? [total, "minute"]
    : total < 48 * 60 ? [Math.floor(total / 60), "hour"] : [Math.floor(total / 1440), "day"];
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

export function dueText(minutes: number): string {
  return minutes < 0 ? `Overdue by ${duration(minutes)}` : `Due in ${duration(minutes)}`;
}
