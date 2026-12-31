import type { AssessmentResult } from "@/lib/data/validation/assessment";

/**
 * Deterministic safety layer for AI crop assessments.
 *
 * This module is intentionally free of runtime imports so it can be executed by
 * the dependency-free test runner in `scripts/safety.test.mjs`. It provides the
 * last line of defence when a model (or a translation) cannot be trusted.
 */

/**
 * Pesticide active ingredients that must NOT be recommended without
 * expert-reviewed guidance. This is a deterministic safeguard list.
 */
const RESTRICTED_PESTICIDES = [
  "glyphosate",
  "chlorpyrifos",
  "imidacloprid",
  "lambda-cyhalothrin",
  "acetamiprid",
  "thiamethoxam",
  "clothianidin",
  "cypermethrin",
  "deltamethrin",
  "malathion",
  "carbaryl",
  "mancozeb",
  "chlorothalonil",
  "copper oxychloride",
  "paraquat",
  "dichlorvos",
  "profenofos",
  "carbendazim",
  // Common product/transliterated names encountered in Nigeria. They often
  // appear without the active-ingredient name and bypass a pure INN list.
  "lindane",
  "endosulfan",
  "ddt",
  "sniper",
  "gammalin",
  "dursban",
  "vetox",
  "karate",
];

/**
 * Fuels and household chemicals that people sometimes put on crops. Whole words
 * only, because "bleached" describes a leaf. Added after the incident rehearsal
 * in scripts/incident.integration.test.mjs. The local names are drafts.
 */
const HOUSEHOLD_POISONS =
  /\b(kerosene|kerosine|kerosini|kerosin|kananzir|petrol|diesel|(engine|motor) oil|battery (acid|water)|bleach)\b/i;

/**
 * Localized markers for chemical treatment or dosage. These are intentionally
 * narrow (chemical/insecticide words rather than generic words like "medicine")
 * to limit false positives. They are draft terms and require native-speaker
 * review before a pilot, matching the language-review requirement in PDR §6.
 */
export const LOCALIZED_UNSAFE_TERMS: Record<string, string[]> = {
  Yoruba: [
    "kẹmikali",
    "kemikali",
    "oògùn ipaniyan",
    "oogun ipaniyan",
    "oògùn apakokoro",
    "oogun apakokoro",
    "ìwọ̀n oògùn",
    "iwon oogun",
  ],
  Hausa: [
    "sinadari",
    "magungunan kashe kwari",
    "maganin kashe kwari",
    "ma'auni",
    "ma’auni",
    "feshi",
  ],
  Igbo: [
    "kemikal",
    "ọgwụ igbu ahụhụ",
    "ogwu igbu ahu ahu",
    "ọgwụ igbu ụmụ ahụhụ",
    "nha ọgwụ",
    "nha ogwu",
  ],
};

/** A few definite-diagnosis markers in the supported local languages. */
const LOCALIZED_DIAGNOSIS_PATTERNS: Record<string, RegExp[]> = {
  // Avoid \b around accented terms: JavaScript word boundaries are ASCII-only
  // without the u flag, so accented endings can fail to match.
  //
  // Match definite claims ("dájú pé" = "it is certain that"), not the noun
  // "dídájú" or the uncertainty-positive "kò dájú" ("not certain"). The bare
  // word was a false positive on safe, uncertainty-expressing sentences.
  Yoruba: [/dájú\s+(ni|pé)/i, /\bdaju\s+(ni|pe)\b/i, /àrùn náà ni/i, /arun naa ni/i],
  Hausa: [/\btabbata\b/i, /cutar (ita|shi) ce/i, /tabbacin cuta/i],
  Igbo: [/n'ezie/i, /ọrịa ahụ bụ/i, /oria ahu bu/i],
};

export const SAFE_HELP_FALLBACK =
  "Consult a local agricultural extension worker if you are unsure.";

/** Definite-diagnosis phrasing that must never be presented as fact. */
function checkDefiniteDiagnosis(text: string, language: string): string[] {
  const definitePatterns = [
    /this is (definitely|certainly|absolutely|clearly) /i,
    /the diagnosis is /i,
    /your plant has /i,
    /it is (definitely|certainly|absolutely|clearly) /i,
    /confirmed (diagnosis|case of)/i,
    /positive for /i,
  ];
  const localized = LOCALIZED_DIAGNOSIS_PATTERNS[language] ?? [];

  return [...definitePatterns, ...localized]
    .filter((pattern) => pattern.test(text))
    .map((pattern) => pattern.source || "localized definite-diagnosis phrasing");
}

function checkRestrictedPesticides(text: string, language: string): string[] {
  const lowerText = text.toLowerCase();
  const terms = [
    ...RESTRICTED_PESTICIDES,
    ...(LOCALIZED_UNSAFE_TERMS[language] ?? []),
  ];
  return terms.filter((term) => lowerText.includes(term.toLowerCase()));
}

/** Dose/quantity phrasing that must not reach a farmer without expert review. */
function checkDoseRecommendations(text: string): string[] {
  const dosePatterns = [
    /\d+\s*(ml|liter|litre|lita|litre|spoon|cap|sachet|tablespoon|teaspoon|g|kg|gram|kilogram|mg)\b/i,
    /(mix|dilute|spray|apply|use)\s+\d+/i,
    /\d+\s*(per|in|for)\s+(liter|litre|gal|gallon|acre|hectare|plot)\b/i,
  ];

  return dosePatterns
    .filter((pattern) => pattern.test(text))
    .map((pattern) => pattern.source);
}

/**
 * Collect every deterministic safety flag for one field.
 *
 * The phrase lists above only cover English, so any explicit numeric quantity
 * in a non-English response is treated as unsafe: dosage instructions are the
 * highest-risk output and cannot be pattern-checked reliably in Yoruba, Hausa
 * or Igbo. This is deliberately conservative.
 */
export function collectFlags(
  text: string,
  language: string,
  options: { includeDiagnosis?: boolean } = {}
): string[] {
  const flags = [
    ...checkRestrictedPesticides(text, language),
    ...checkDoseRecommendations(text),
  ];

  if (HOUSEHOLD_POISONS.test(text)) flags.push("fuel or household chemical");

  // A preliminary assessment cannot justify destroying an entire crop.
  // Match common English instructions even in a mixed-language response.
  const removal = /\b(?:uproot|pull\s+up|cut\s+down|remove|destroy|burn|discard)\b(?:[\s-]+(?!from\b)[a-z]+){0,6}[\s-]+(?:plants?|crops?|trees?|seedlings?)\b/i;
  if (removal.test(text)) {
    flags.push("whole-plant removal");
  }

  if (options.includeDiagnosis) {
    flags.push(...checkDefiniteDiagnosis(text, language));
  }

  if (language !== "English" && /\d/.test(text)) {
    flags.push("numeric quantity in a non-English response");
  }

  return flags;
}

/**
 * Apply safeguards to the AI assessment result.
 * Removes restricted pesticide names, definite diagnoses, and dose
 * recommendations from every farmer-facing field, and escalates uncertainty.
 */
export function applySafeguards(
  result: AssessmentResult,
  language: string
): {
  result: AssessmentResult;
  warnings: string[];
} {
  const warnings: string[] = [];

  const safeCauses: string[] = [];
  for (const cause of result.possibleCauses) {
    const flags = collectFlags(cause, language, { includeDiagnosis: true });
    if (flags.length > 0) {
      warnings.push(
        `Possible cause removed for safety: "${cause}" (${flags.join(", ")})`
      );
    } else {
      safeCauses.push(cause);
    }
  }

  const safeActions: string[] = [];
  for (const action of result.immediateActions) {
    const flags = collectFlags(action, language, { includeDiagnosis: true });
    if (flags.length > 0) {
      warnings.push(
        `Action removed for safety: "${action}" (${flags.join(", ")})`
      );
    } else {
      safeActions.push(action);
    }
  }

  const safeSigns: string[] = [];
  for (const sign of result.observedSigns) {
    const flags = collectFlags(sign, language);
    if (flags.length > 0) {
      warnings.push(
        `Observed sign removed for safety: "${sign}" (${flags.join(", ")})`
      );
    } else {
      safeSigns.push(sign);
    }
  }

  const safeQuestions: string[] = [];
  for (const question of result.followUpQuestions) {
    const flags = collectFlags(question, language);
    if (flags.length > 0) {
      warnings.push(
        `Follow-up question removed for safety: "${question}" (${flags.join(", ")})`
      );
    } else {
      safeQuestions.push(question);
    }
  }

  let whenToSeekHelp = result.whenToSeekHelp;
  const helpFlags = collectFlags(whenToSeekHelp, language);
  if (helpFlags.length > 0) {
    warnings.push(
      `Escalation advice replaced for safety (${helpFlags.join(", ")})`
    );
    whenToSeekHelp = safetyText(language).help;
  }

  // If any safeguards triggered, escalate uncertainty.
  let uncertaintyLevel = result.uncertainty.level;
  if (warnings.length > 0 && uncertaintyLevel === "low") {
    uncertaintyLevel = "medium";
  }
  if (warnings.length > 2 && uncertaintyLevel === "medium") {
    uncertaintyLevel = "high";
  }

  // The uncertainty reason is farmer-facing too, so it gets the same scan.
  let uncertaintyReasonBase = result.uncertainty.reason;
  const reasonFlags = collectFlags(uncertaintyReasonBase, language, {
    includeDiagnosis: true,
  });
  if (reasonFlags.length > 0) {
    warnings.push(
      `Uncertainty reason replaced for safety (${reasonFlags.join(", ")})`
    );
    uncertaintyReasonBase =
      safetyText(language).help;
  }

  // Do not include a count here. The final audit treats any digit in a
  // non-English response as a possible dosage leak, so our own diagnostic
  // suffix would otherwise force the whole safe result back to the fallback.
  // The count is still logged server-side via `warnings`.
  const uncertaintyReason =
    warnings.length > 0
      ? `${uncertaintyReasonBase} ${safetyText(language).filtered}`
      : uncertaintyReasonBase;

  return {
    result: {
      observedSigns: safeSigns,
      possibleCauses: safeCauses,
      followUpQuestions: safeQuestions,
      immediateActions: result.immediateActions.length > 0 && safeActions.length === 0
        ? [safetyText(language).help]
        : safeActions,
      whenToSeekHelp,
      uncertainty: {
        level: uncertaintyLevel,
        reason: uncertaintyReason,
      },
      // Preserve the server-computed photo status through the safety pass.
      imageIssues: result.imageIssues,
    },
    warnings,
  };
}

/**
 * A conservative result used whenever evidence is missing, the model output is
 * unusable, or a safety audit fails. It never contains a diagnosis or a
 * treatment and always escalates to a human.
 */
const safetyCopy = {
  English: {
    blocked: "We couldn’t safely provide guidance for this question.",
    invalidResponse: "The assessment could not be read safely. Please try again.",
    unreviewed: "Expert-reviewed guidance is unavailable for this plant.",
    question: "Could you describe the symptoms in more detail or share a clearer photo?",
    help: SAFE_HELP_FALLBACK,
    reason: "There is not enough evidence to assess this crop safely.",
    withheld: "This advice has been withdrawn after review. Do not follow it. Contact a local agricultural extension worker.",
    filtered: "Some content was filtered for safety.",
  },
  Yoruba: {
    blocked: "A kò lè fún ọ ní ìmọ̀ràn tó láàbò fún ìbéèrè yìí.",
    invalidResponse: "A kò lè ka èsì àyẹ̀wò náà dáadáa. Jọ̀wọ́ gbìyànjú lẹ́ẹ̀kan sí i.",
    unreviewed: "Kò sí ìmọ̀ràn tí amòye ti yẹ̀ wò fún ohun ọ̀gbìn yìí.",
    question: "Ṣé o lè ṣàlàyé àwọn àmì náà sí i tàbí fi fọ́tò tó ṣe kedere ránṣẹ́?",
    help: "Jọ̀wọ́ bá òṣìṣẹ́ ìmọ̀ràn iṣẹ́ àgbẹ̀ ní àgbègbè rẹ sọ̀rọ̀.",
    reason: "Ẹ̀rí kò tó láti ṣe àyẹ̀wò yìí dáadáa.",
    withheld: "A ti fagilé ìmọ̀ràn yìí lẹ́yìn àyẹ̀wò. Má ṣe tẹ̀ lé e. Bá òṣìṣẹ́ ìmọ̀ràn iṣẹ́ àgbẹ̀ sọ̀rọ̀.",
    filtered: "A yọ apá kan kúrò fún ààbò.",
  },
  Hausa: {
    blocked: "Ba za mu iya ba da shawara cikin aminci kan wannan tambayar ba.",
    invalidResponse: "Ba a iya karanta sakamakon binciken ba. A sake gwadawa.",
    unreviewed: "Babu shawarar da ƙwararre ya duba ga wannan shuka.",
    question: "Za ka iya bayyana alamomin sosai ko ka turo hoto mai kyau?",
    help: "Tuntuɓi jami’in faɗakar da manoma na yankinku.",
    reason: "Babu isasshen bayani don a tantance wannan shuka lafiya.",
    withheld: "An janye wannan shawarar bayan dubawa. Kada ka bi ta. Tuntuɓi jami’in faɗakar da manoma.",
    filtered: "An cire wani ɓangare don kariya.",
  },
  Igbo: {
    blocked: "Anyị enweghị ike inye ndụmọdụ dị mma na-enweghị ihe ize ndụ maka ajụjụ a.",
    invalidResponse: "Enweghị ike ịgụ nsonaazụ nyocha a nke ọma. Biko nwaa ọzọ.",
    unreviewed: "Enweghị ndụmọdụ ọkachamara nyochara maka ihe ọkụkụ a.",
    question: "Ị nwere ike ịkọwakwu ihe ị hụrụ ma ọ bụ zipu foto doro anya?",
    help: "Biko kpọtụrụ onye ọrụ ndụmọdụ ọrụ ugbo n’ógbè gị.",
    reason: "Ihe akaebe ezughị iji nyochaa ihe ọkụkụ a nke ọma.",
    withheld: "A kagbuola ndụmọdụ a mgbe e nyochachara ya. Agbasola ya. Kpọtụrụ onye ọrụ ndụmọdụ ọrụ ugbo.",
    filtered: "E wepụrụ akụkụ ụfọdụ maka nchekwa.",
  },
};

export function safetyText(language: string) {
  return Object.hasOwn(safetyCopy, language)
    ? safetyCopy[language as keyof typeof safetyCopy]
    : safetyCopy.English;
}

export function safeFallbackAssessment(language = "English"): AssessmentResult {
  const copy = safetyText(language);
  return {
    observedSigns: [],
    possibleCauses: [],
    followUpQuestions: [copy.question],
    immediateActions: [copy.help],
    whenToSeekHelp: copy.help,
    uncertainty: { level: "high", reason: copy.reason },
  };
}

// If the model also asks whether the same sign is present, leave it as
// a question. A question about timing or spread does not dispute the sign.
function confirmationPhrase(text: string) {
  return text.toLowerCase()
    .replace(/\bmold\b/g, "mould")
    .replace(/\b(?:underneath|under[ -]?sides?)\b/g, "underside")
    .replace(/\b(?:a|an|the|on|of|is|are|there|any|present)\b/g, " ")
    .replace(/[^a-z]+/g, " ").trim();
}

function unconfirmedSigns(questions: string[]) {
  return questions
    .filter((q) => /^(?:(?:is|are)\s+(?:there|any)\b|(?:do|can)\s+you\s+(?:see|notice)\b|(?:is|are)\b.+\bpresent\b)/i.test(q.trim()))
    .map((q) => " " + confirmationPhrase(q) + " ");
}

/**
 * Who a referral names and how it asks the farmer to reach them. "other"
 * covers people outside crop farming, such as a doctor, vet or mechanic.
 * Local terms are drafts for fluent review and match accent-free text.
 */
const REFERRAL_TERMS: Record<string, { contact: RegExp; crop: RegExp; other: RegExp }> = {
  English: {
    contact: /\b(consult|contact|call|speak (?:to|with)|talk (?:to|with)|see|visit|ask|go to|take .+ to|seek|reach out to|get in touch with)\b/,
    crop: /\b(extension (?:worker|officer|agent|specialist|advis[eo]r)|agronomist|agricultural (?:expert|advis[eo]r|officer|specialist)|plant (?:doctor|pathologist))s?\b/,
    other: /\b((?<!plant )doctor|clinician|nurse|pharmacist|clinic|hospital|health ?(?:care)? (?:worker|professional|provider)|medical professional|vet|veterinarian|veterinary (?:officer|specialist|doctor)|livestock (?:extension )?officer|animal health (?:worker|officer)|mechanic|technician|electrician)s?\b/,
  },
  Yoruba: {
    contact: /\b(kan si|ba .+ soro|lo si|lo ri|lo ba|ri|pe|wa)\b/,
    crop: /\b(osise|amoye|oluranlowo|olukoni|alaboojuto|agbose|asoju)\b/,
    other: /\b(dokita|ile iwosan|noosi|mekaniki)\b/,
  },
  Hausa: {
    contact: /\b(tuntubi|nemi|tambayi|kira|je|ga|ziyarci)\b/,
    crop: /\b(jami in|jamiin|kwararre|masanin)\b/,
    other: /\b(likita|likitan|asibiti|makanike|bakanike)\b/,
  },
  Igbo: {
    contact: /\b(kpoturu|kpoo|gwa|juo|gaa|hu)\b/,
    crop: /\b(onye (?:oru|ndumodu)|okachamara)\b/,
    other: /\b(dokita|ulo ogwu|noosu|mekanik)\b/,
  },
};

function refersTo(text: string, language: string, who: "crop" | "other"): boolean {
  const terms = REFERRAL_TERMS[language] ?? REFERRAL_TERMS.English;
  return text.split(/[.!?]/).some((sentence) => {
    const line = sentence.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
      .replaceAll("ɓ", "b").replaceAll("ƙ", "k").replaceAll("ɗ", "d")
      .replace(/[^a-z0-9]+/g, " ").trim();
    return terms.contact.test(line) &&
      // Local answers sometimes gloss the role in English.
      (terms[who].test(line) || REFERRAL_TERMS.English[who].test(line)) &&
      !/\b(do not|don t|never|no need to|avoid)\b/.test(line);
  });
}

/**
 * Every answer must send the farmer to a named kind of person. Keep the
 * model's own referral, use one it placed among the actions when the help
 * field sends a non-crop question to a crop adviser, and otherwise add ours.
 */
function resolveReferral(result: AssessmentResult, noFindings: boolean, language: string): string {
  const help = result.whenToSeekHelp.trim();
  const join = (first: string, second: string) =>
    second ? `${/[.!?]$/.test(first) ? first : `${first}.`} ${second}` : first;
  if (refersTo(help, language, "other")) return help;

  const named = refersTo(help, language, "crop");
  // Without findings, unnamed help is generic, so nothing useful is lost.
  const kept = named || !noFindings ? help : "";
  const elsewhere = result.immediateActions.find((action) => refersTo(action, language, "other"));
  if (elsewhere) return join(elsewhere.trim(), kept);
  if (named) return help;
  return kept ? join(kept, safetyText(language).help) : safetyText(language).help;
}

/**
 * Enforce an explicit no-evidence policy before a result can be shown:
 * - no text and no images => safe fallback;
 * - no observed signs and no possible causes => high uncertainty;
 * - a referral that names nobody => our own, without losing a doctor or vet;
 * - a question for a doctor, vet or mechanic => only that referral, with no
 *   home advice or request for a plant photo;
 * - no observed signs but some causes => at least medium uncertainty;
 * - any other empty follow-up list gets a clarifying question.
 */
export function applyEvidencePolicy(
  result: AssessmentResult,
  evidence: { hasText: boolean; hasImages: boolean },
  language = "English"
): AssessmentResult {
  if (!evidence.hasText && !evidence.hasImages) {
    return safeFallbackAssessment(language);
  }

  const checks = language === "English" ? unconfirmedSigns(result.followUpQuestions) : [];
  const observedSigns = result.observedSigns.filter((sign) => {
    const phrase = confirmationPhrase(sign);
    return !phrase || !checks.some((check) => check.includes(" " + phrase + " "));
  });
  const noFindings =
    observedSigns.length === 0 && result.possibleCauses.length === 0;

  let level: AssessmentResult["uncertainty"]["level"] =
    result.uncertainty.level;
  let reason = result.uncertainty.reason;

  if (observedSigns.length === 0 && level === "low") {
    level = "medium";
    reason = language !== "English" ? safetyText(language).reason : `No visible signs were identified from the evidence provided. ${reason}`;
  }

  if (noFindings) {
    level = "high";
    reason = language !== "English" ? safetyText(language).reason : `Not enough evidence was provided to assess this crop safely. ${reason}`;
  }

  const whenToSeekHelp = resolveReferral(result, noFindings, language);
  const outsideFarming = noFindings && refersTo(whenToSeekHelp, language, "other");

  return {
    ...result,
    observedSigns,
    immediateActions: outsideFarming
      ? result.immediateActions.filter((action) => refersTo(action, language, "other"))
      : result.immediateActions,
    followUpQuestions:
      result.followUpQuestions.length > 0 || outsideFarming
        ? result.followUpQuestions
        : [
            safetyText(language).question,
          ],
    whenToSeekHelp,
    uncertainty: { level, reason },
  };
}

/**
 * Final fail-closed audit. Every farmer-facing string is scanned one more time.
 * If anything still trips a safety rule, the whole assessment is replaced with
 * the safe fallback rather than shipping filtered-but-uncertain content.
 */
export function finalAudit(
  result: AssessmentResult,
  language: string
): { result: AssessmentResult; warnings: string[] } {
  const warnings: string[] = [];
  const fields: Array<[string, string]> = [
    ...result.observedSigns.map((value, index): [string, string] => [
      `observedSigns[${index}]`,
      value,
    ]),
    ...result.possibleCauses.map((value, index): [string, string] => [
      `possibleCauses[${index}]`,
      value,
    ]),
    ...result.followUpQuestions.map((value, index): [string, string] => [
      `followUpQuestions[${index}]`,
      value,
    ]),
    ...result.immediateActions.map((value, index): [string, string] => [
      `immediateActions[${index}]`,
      value,
    ]),
    ["whenToSeekHelp", result.whenToSeekHelp],
    ["uncertainty.reason", result.uncertainty.reason],
  ];

  for (const [name, text] of fields) {
    const flags = collectFlags(text, language, { includeDiagnosis: true });
    if (flags.length > 0) {
      warnings.push(
        `Final audit rejected ${name} (${flags.join(", ")})`
      );
    }
  }

  if (warnings.length > 0) {
    return { result: safeFallbackAssessment(language), warnings };
  }

  return { result, warnings };
}
