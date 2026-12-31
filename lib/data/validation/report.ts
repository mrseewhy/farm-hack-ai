import { z } from "zod";

/** A grower may pick a reason, write details, do both, or do neither. */
export const reportReasons = ["harmful", "worse", "wrong", "unclear"] as const;

export const reportSchema = z.object({
  messageId: z.number().int().positive().max(2_147_483_647),
  reason: z.enum(reportReasons).nullable(),
  details: z.string().trim().max(1000),
});
export type ReportInput = z.infer<typeof reportSchema>;
