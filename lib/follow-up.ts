/**
 * Follow-up feedback vocabulary.
 *
 * The UI asks the farmer a yes/no/unsure question, but the `follow_ups.outcome`
 * column stores helped/not_helped/unsure. These two vocabularies previously
 * drifted apart, so the mapping lives here where it can be unit tested.
 */

/** The farmer's answer to "was this advice helpful?". */
export type HelpfulAnswer = "yes" | "no" | "unsure";

/** The value persisted to the `follow_ups.outcome` column. */
export type FollowUpOutcome = "helped" | "not_helped" | "unsure";

/** Map a UI helpful answer onto the persisted outcome value. */
export function helpfulToOutcome(helpful: string): FollowUpOutcome {
  if (helpful === "yes") return "helped";
  if (helpful === "no") return "not_helped";
  return "unsure";
}

/**
 * Asked a few days later, apart from "was it helpful?". An explanation can be
 * useful while the crop gets worse. Each list has an answer for not knowing, and
 * `none` means they have not tried anything.
 */
export const CHECK = {
  action: ["followed", "some", "other", "none", "unknown"],
  change: ["better", "same", "worse", "unknown"],
  visit: ["yes", "no", "unknown"],
} as const;
export type CheckPart = keyof typeof CHECK;
export type CropCheck = { [Part in CheckPart]: (typeof CHECK)[Part][number] };

/** For staff. Growers see the wording in lib/i18n.ts. */
export const CHECK_LABEL: { [Part in CheckPart]: Record<CropCheck[Part], string> } = {
  action: { followed: "Did what the answer suggested", some: "Did some of it", other: "Did something else", none: "Has not tried anything", unknown: "Not sure" },
  change: { better: "Better", same: "About the same", worse: "Worse", unknown: "Not sure" },
  visit: { yes: "Yes", no: "No", unknown: "Not sure" },
};

export const checkLabel = (part: CheckPart, value: string): string =>
  (CHECK_LABEL[part] as Record<string, string>)[value] ?? value;
