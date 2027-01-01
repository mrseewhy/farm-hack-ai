import { z } from "zod";

const id = z.number().int().min(0).max(2_147_483_647);

export const contactMethods = ["call", "whatsapp"] as const;
export const contactResults = ["none", "reached", "failed"] as const;
export const visitDecisions = ["undecided", "not_needed", "planned", "done"] as const;

/** The farmer opened a withdrawn answer, or confirmed reading the notice. Browsers name both by public id. */
export const receiptSchema = z.object({ messageId: z.uuid(), reviewId: z.uuid(), read: z.boolean() });
export type ReceiptInput = { messageId: number; reviewId: string; read: boolean };

/** Permission to phone or message about one answer, with the number to use. */
export const permissionSchema = z.object({
  messageId: z.uuid(),
  method: z.enum(contactMethods),
  contact: z.string().trim().max(40).regex(/^[\d\s()+.-]+$/).transform((text) => text.replace(/(?!^\+)\D/g, ""))
    .pipe(z.string().regex(/^\+?\d{8,15}$/)),
});
export type PermissionInput = Omit<z.infer<typeof permissionSchema>, "messageId"> & { messageId: number };

export const caseUpdateSchema = z.object({
  assessmentId: id.positive(),
  contact: z.enum(contactResults),
  visit: z.enum(visitDecisions),
  /** A date in Nigeria. Empty only when the case closes. */
  nextCheck: z.iso.date().nullable(),
  close: z.boolean(),
  /** For staff only. Never sent to the farmer. */
  note: z.string().trim().min(3).max(2000),
  /** What the page showed when this was written. */
  seenUpdateId: id,
  seenReviewId: id,
  seenPermission: z.boolean(),
});
export type CaseUpdateInput = z.infer<typeof caseUpdateSchema>;
