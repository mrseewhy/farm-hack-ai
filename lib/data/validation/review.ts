import { z } from "zod";

const id = z.number().int().min(0).max(2_147_483_647);

export const reviewSchema = z.object({
  assessmentId: id.positive(),
  decision: z.enum(["approved", "needs_follow_up", "unsafe", "reinstate_requested"]),
  /** For staff only. Never sent to the farmer. */
  notes: z.string().trim().min(3).max(2000),
  /** Shown to the farmer in place of withdrawn advice. */
  correction: z.string().trim().max(2000),
  /** The newest decision and report on the page when this one was made. */
  seenReviewId: id,
  seenReportId: id,
}).refine(({ decision, correction }) => !correction || decision === "unsafe", "Only withdrawn advice can have a correction.");

export type ReviewInput = z.infer<typeof reviewSchema>;
