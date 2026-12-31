"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { CHOICES, DATA_PROCESSING_CONSENT, isAcceptedConsentVersion } from "@/lib/consent";
import { recordActivity } from "@/lib/data/activity";
import { giveConsent, stopConsent } from "@/lib/data/consents";
import { db } from "@/lib/data/dal";
import { acceptInvitation, type JoinResult } from "@/lib/data/invitations";
import { joinSchema, type JoinInput } from "@/lib/data/validation/invitation";

async function farmer() {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user.role === "farmer" ? session.user.id : null;
}

/** Accept the policy version the page showed. An out-of-date page is refused. */
export async function acceptPolicy(version: string, from: "chat" | "profile"): Promise<{ ok: boolean }> {
  const userId = await farmer();
  if (!userId || !isAcceptedConsentVersion(version)) return { ok: false };
  await db.transaction(async (tx) => {
    if (await giveConsent(tx, userId, DATA_PROCESSING_CONSENT, from === "profile" ? "profile" : "chat")) {
      await recordActivity(tx, userId, "policy_accepted");
    }
  });
  return { ok: true };
}

/** Stop new questions and drop any still waiting for an answer. Saved chats stay. */
export async function withdrawPolicy(): Promise<{ ok: boolean }> {
  const userId = await farmer();
  if (!userId) return { ok: false };
  await db.transaction(async (tx) => {
    if (await stopConsent(tx, userId, DATA_PROCESSING_CONSENT)) await recordActivity(tx, userId, "policy_withdrawn");
  });
  return { ok: true };
}

const choiceSchema = z.object({ choice: z.enum(CHOICES), on: z.boolean() });

export async function saveChoice(input: z.infer<typeof choiceSchema>): Promise<{ ok: boolean }> {
  const parsed = choiceSchema.safeParse(input);
  const userId = parsed.success && await farmer();
  if (!parsed.success || !userId) return { ok: false };
  const { choice, on } = parsed.data;
  await db.transaction(async (tx) => {
    const changed = on ? await giveConsent(tx, userId, choice, "profile") : await stopConsent(tx, userId, choice);
    if (changed) await recordActivity(tx, userId, on ? "choice_given" : "choice_stopped");
  });
  return { ok: true };
}

/** Use an invitation. The link and code are the only proof needed, so no session is read. */
export async function joinVunata(input: JoinInput): Promise<JoinResult | { error: "errorAuthGeneric" }> {
  const parsed = joinSchema.safeParse(input);
  if (!parsed.success) return { error: "errorAuthGeneric" };
  try {
    return await db.transaction((tx) => acceptInvitation(tx, parsed.data));
  } catch {
    // Never log this error. It can include the password hash.
    return { error: "errorAuthGeneric" };
  }
}
