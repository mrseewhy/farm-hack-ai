import { describesSpread, plain } from "@/lib/triage";

/**
 * One optional question before the first message is sent. Each answer is a
 * sentence the farmer could have typed, so what they see is exactly what the AI
 * and staff read. The last answer is always "Not sure".
 */
export const INTAKE = {
  spread: { question: "askSpread", answers: ["spreadYes", "spreadNo"], unsure: "spreadUnsure" },
  duration: { question: "askDuration", answers: ["durationDays", "durationWeeks", "durationLonger"], unsure: "durationUnsure" },
  change: { question: "askChange", answers: ["changeRain", "changeDry", "changeFed", "changeNone"], unsure: "changeUnsure" },
  growth: { question: "askGrowth", answers: ["growthSeedling", "growthLeaves", "growthFruit"], unsure: "growthUnsure" },
} as const;
export type IntakeKind = keyof typeof INTAKE;

// Already said, so not asked. A missed word only means one question too many.
// The Yoruba, Hausa and Igbo words are drafts and need a fluent speaker.
const SAID: Record<IntakeKind, RegExp> = {
  spread: /\b(spread\w*|worse|worsening|same|ran ka|tan ka|yadu\w*|gbasaa|agbasa)\b/,
  duration: /\b(days?|weeks?|months?|yesterday|today|since|ago|ana|loni|ose|osu|jiya|yau|mako|makonni|kwana|unyaahu|taa|izu|ubochi|onwa)\b/,
  change: /\b(rain\w*|dry|drought|fertili[sz]er|manure|spray\w*|water\w*|ajile|ogbele|taki|fari|feshi|mmiri|fatilaiza|okochi)\b/,
  growth: /\b(seedlings?|flower\w*|fruit\w*|young|old|transplant\w*|ododo|eso|fure|ifuru|mkpuru)\b/,
};
// Often caused by water, food or weather, so ask about those before timing.
const WEATHER = /\b(yellow\w*|wilt\w*|droop\w*|curl\w*|ofeefee|rawaya|odo|kponwu\w*)\b/;

/** The most useful thing the message does not say yet. Spread comes first because it decides how soon someone should look. */
export function nextQuestion(text: string): IntakeKind | null {
  const words = plain(text);
  const order: IntakeKind[] = WEATHER.test(words) ? ["spread", "change", "duration", "growth"] : ["spread", "duration", "change", "growth"];
  return order.find((kind) => !SAID[kind].test(words) && !(kind === "spread" && describesSpread(text))) ?? null;
}

// People and animals come before crops. A plant doctor is a crop expert.
const MEDICAL = /(?<!plant )\b(doctors?|hospitals?|clinics?|nurses?|poison\w*|vets?|veterinar\w+|dokita|ile iwosan|noosi|likitan?|asibiti|ulo ogwu|noosu)\b/;

/** Advice that should be read before anything else. */
export function isUrgent(help: string, spreading: boolean): boolean {
  return spreading || MEDICAL.test(plain(help));
}
