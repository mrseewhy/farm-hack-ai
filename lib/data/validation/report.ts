import { z } from "zod";

/** A grower may pick a reason, write details, do both, or do neither. */
export const reportReasons = ["harmful", "worse", "wrong", "unclear"] as const;

export const reportSchema = z.object({
  messageId: z.uuid(),
  reason: z.enum(reportReasons).nullable(),
  details: z.string().trim().max(1000),
});
/** As saved, with the message found for its owner. */
export type ReportInput = Omit<z.infer<typeof reportSchema>, "messageId"> & { messageId: number };
