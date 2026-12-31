import { sql } from "drizzle-orm";
import { db } from "./dal/db";
import { CHOICES, CONSENT_POLICY_VERSION, DATA_PROCESSING_CONSENT, type Choice } from "@/lib/consent";

type Tx = Pick<typeof db, "execute">;
type Key = Choice | typeof DATA_PROCESSING_CONSENT;

// Internal only. `userId` must come from the session or a verified invitation.
// The lock is the one questions and AI requests take, so a withdrawal cannot
// slip between the check and the save.
const lock = (tx: Tx, userId: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${userId}, 0))`);

/** Whether this person's acceptance still stands. Someone with no record has not accepted. */
export async function hasAccepted(tx: Tx, userId: string, version: "current" | "any" = "current"): Promise<boolean> {
  await lock(tx, userId);
  const { rows } = await tx.execute(sql`
    select 1 from user_consents where user_id = ${userId} and consent_key = ${DATA_PROCESSING_CONSENT}
      and revoked_at is null ${version === "any" ? sql`` : sql`and policy_version = ${CONSENT_POLICY_VERSION}`} limit 1`);
  return rows.length > 0;
}

/** For pages. The server checks again when a question is sent. */
export const acceptedPolicy = (userId: string) => db.transaction((tx) => hasAccepted(tx, userId));

/** Record a decision to agree. Returns false when it was already recorded. */
export async function giveConsent(tx: Tx, userId: string, key: Key, source: "invitation" | "profile" | "chat"): Promise<boolean> {
  await lock(tx, userId);
  const { rows } = await tx.execute(sql`
    insert into user_consents (user_id, consent_key, policy_version, source)
    select ${userId}, ${key}, ${CONSENT_POLICY_VERSION}, ${source}
    where not exists (select 1 from user_consents where user_id = ${userId} and consent_key = ${key}
      and revoked_at is null ${key === DATA_PROCESSING_CONSENT ? sql`and policy_version = ${CONSENT_POLICY_VERSION}` : sql``})
    returning id`);
  return rows.length > 0;
}

/** Withdraw it. Returns false when there was nothing to withdraw. */
export async function stopConsent(tx: Tx, userId: string, key: Key): Promise<boolean> {
  await lock(tx, userId);
  const { rows } = await tx.execute(sql`
    update user_consents set revoked_at = now()
    where user_id = ${userId} and consent_key = ${key} and revoked_at is null returning id`);
  // Questions still waiting for an answer must not reach the AI after this.
  if (key === DATA_PROCESSING_CONSENT) await tx.execute(sql`
    delete from assessment_jobs where user_id = ${userId} and status in ('queued', 'running')`);
  return rows.length > 0;
}

export async function readChoices(userId: string): Promise<Choice[]> {
  const { rows } = await db.execute<{ consent_key: string }>(sql`
    select distinct consent_key from user_consents where user_id = ${userId} and revoked_at is null`);
  return CHOICES.filter((choice) => rows.some((row) => row.consent_key === choice));
}
