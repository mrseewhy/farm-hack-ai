import { z } from "zod";
import { CHOICES, isAcceptedConsentVersion } from "@/lib/consent";

export const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export const joinSchema = z.object({
  token: tokenSchema,
  code: z.string().transform((text) => text.replace(/\D/g, "")).pipe(z.string().length(6)),
  // The same limits Better Auth applies to signup.
  password: z.string().min(8).max(128),
  language: z.enum(["English", "Yoruba", "Hausa", "Igbo"]),
  policyVersion: z.string().refine(isAcceptedConsentVersion),
  choices: z.array(z.enum(CHOICES)).max(CHOICES.length),
});
export type JoinInput = z.infer<typeof joinSchema>;
