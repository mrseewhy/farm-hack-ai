/**
 * What informed one answer.
 *
 * Built from facts the server recorded, never from the model's own words. This
 * module has no runtime imports, so tests and client components can use it.
 */

/** Saved with each answer. Contains no farmer text or model output. */
export type AnswerDetails = {
  promptVersion: string;
  modelRequested: string;
  /** Null when no model was called. */
  modelUsed: string | null;
  attempts: number;
  /** "fallback" means the farmer got a standard message, not the AI's text. */
  outcome: "ok" | "filtered" | "fallback";
  crop: string;
  hasText: boolean;
  photos: { total: number; examined: number };
  earlierMessages: number;
};

/**
 * - approved: staff checked this answer, and that is their latest decision
 * - reviewed: every reference given to the AI was checked by a named expert
 * - source: the AI was given references, but not all were expert-reviewed
 * - general: the AI had no references
 */
export type AnswerBasis = "approved" | "reviewed" | "source" | "general";

/** Null means nothing can be claimed: a standard message or an older record. */
export function answerBasis(
  assessment: { citations?: Array<{ provenance: string }> },
  details: Pick<AnswerDetails, "outcome"> | null,
  approved: boolean,
): AnswerBasis | null {
  if (details?.outcome === "fallback") return null;
  if (approved) return "approved";
  const sources = assessment.citations ?? [];
  if (sources.length) {
    return sources.every(({ provenance }) => provenance === "expert_reviewed") ? "reviewed" : "source";
  }
  return details ? "general" : null;
}

export const BASIS_LABEL = {
  approved: "basisApproved", reviewed: "basisReviewed", source: "basisSource", general: "basisGeneral",
} as const satisfies Record<AnswerBasis, string>;
