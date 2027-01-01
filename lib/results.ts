/** The results page: shared names and sums. No runtime imports, so tests can use it. */

export const PERIODS = [7, 30, 90] as const;

export const COST_KINDS = {
  staff: "Staff time",
  transport: "Transport and visits",
  messaging: "Calls and messages",
  storage: "Hosting, database and photos",
  ai: "Google AI bill",
  other: "Other",
} as const;
export type CostKind = keyof typeof COST_KINDS;

/** "12 of 40 (30%)". A share of fewer than 10 is a count, because a percentage would look more certain than it is. */
export function share(part: number, whole: number): string {
  if (!whole) return "None yet";
  return whole < 10 ? `${part} of ${whole}` : `${part} of ${whole} (${Math.round((part / whole) * 100)}%)`;
}

export const naira = (amount: number) => `₦${Math.round(amount).toLocaleString("en-NG")}`;

/** Cost shared over a count, or null when there is nothing to divide by. */
export const each = (total: number, count: number): number | null => count > 0 ? total / count : null;

/** "45 min", "5 h", "3 days". */
export function wait(hours: number | null): string {
  if (hours === null) return "None yet";
  return hours < 1 ? `${Math.max(1, Math.round(hours * 60))} min` : hours < 48 ? `${Math.round(hours)} h` : `${Math.round(hours / 24)} days`;
}

/** How a WhatsApp question ended. Only the first two are completed answers. */
export const STAFFED_RESULTS = {
  answered: "A person answered it",
  referred: "Sent to an extension officer",
  web: "Moved to the web chat",
  silent: "They stopped replying",
  stopped: "They asked us to stop",
} as const;
export type StaffedResult = keyof typeof STAFFED_RESULTS;

/** People write in any of these, and other languages, on WhatsApp. */
export const STAFFED_LANGUAGES = ["English", "Pidgin", "Yoruba", "Hausa", "Igbo", "Other"] as const;
