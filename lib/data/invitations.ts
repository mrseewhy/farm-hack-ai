import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { sql } from "drizzle-orm";
import { db } from "./dal/db";
import { giveConsent } from "./consents";
import { DATA_PROCESSING_CONSENT } from "@/lib/consent";
import type { JoinInput } from "./validation/invitation";

type Tx = Pick<typeof db, "execute">;
type Role = "farmer" | "manager" | "admin";

/** Proposed limits. Agree them before enrolling a group. */
export const INVITATION_DAYS = 7;
export const CODE_ATTEMPTS = 5;

const sha = (text: string) => createHash("sha256").update(text).digest("hex");

// The code is hashed with the link's secret, which is never stored, so the
// table alone cannot be searched for the six digits.
function secrets() {
  const token = randomBytes(32).toString("base64url");
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  return { token, code, tokenHash: sha(token), codeHash: sha(`${token}:${code}`) };
}

// Internal only. The caller must have checked that `actor` may manage this role.

/** Returns the link secret and code. They cannot be read again. */
export async function createInvitation(tx: Tx, actor: string, person: { name: string; email: string; role: Role }) {
  const { rows: [taken] } = await tx.execute<{ joined: boolean }>(sql`
    select true as joined from "user" where email = ${person.email}
    union all select false from account_invitations where email = ${person.email}`);
  if (taken) return { error: taken.joined ? "That email is already registered." : "That email already has an invitation. Use New link beside their name." };
  const id = randomUUID();
  const { token, code, tokenHash, codeHash } = secrets();
  await tx.execute(sql`
    insert into account_invitations (id, email, name, role, token_hash, code_hash, invited_by, expires_at)
    values (${id}, ${person.email}, ${person.name}, ${person.role}, ${tokenHash}, ${codeHash}, ${actor},
      now() + make_interval(days => ${INVITATION_DAYS}::int))`);
  return { id, token, code };
}

/** Replaces the link and code. The earlier ones stop working. */
export async function renewInvitation(tx: Tx, actor: string, id: string) {
  const { token, code, tokenHash, codeHash } = secrets();
  await tx.execute(sql`
    update account_invitations set token_hash = ${tokenHash}, code_hash = ${codeHash}, attempts = 0,
      invited_by = ${actor}, sent_at = now(), expires_at = now() + make_interval(days => ${INVITATION_DAYS}::int)
    where id = ${id}`);
  return { id, token, code };
}

// An invitation is only as good as the person who sent it: it stops working if
// they are banned, removed or no longer allowed to add that kind of account.
const usable = sql`i.expires_at > now() and i.attempts < ${CODE_ATTEMPTS} and exists (
  select 1 from "user" u where u.id = i.invited_by and not u.banned
    and (u.role = 'admin' or (u.role = 'manager' and i.role = 'farmer')))`;

/** Whether a link still works. Gives away nothing about the person invited. */
export async function readInvitation(token: string): Promise<{ farmer: boolean } | null> {
  const { rows: [row] } = await db.execute<{ role: Role }>(sql`
    select i.role from account_invitations i where i.token_hash = ${sha(token)} and ${usable}`);
  return row ? { farmer: row.role === "farmer" } : null;
}

export type JoinResult = { email: string } | { error: "joinInvalid" | "joinCodeWrong" | "joinRegistered" };

/**
 * Create the account with the person's own password and choices, and use up the
 * invitation. Refusals are returned so that a wrong code is still counted.
 */
export async function acceptInvitation(tx: Tx, input: JoinInput): Promise<JoinResult> {
  const { rows: [invitation] } = await tx.execute<{ id: string; email: string; name: string; role: Role; code_hash: string }>(sql`
    select i.* from account_invitations i where i.token_hash = ${sha(input.token)} and ${usable} for update of i`);
  if (!invitation) return { error: "joinInvalid" };
  const { id, email, name, role } = invitation;
  if (invitation.code_hash !== sha(`${input.token}:${input.code}`)) {
    const { rows: [now] } = await tx.execute<{ attempts: number }>(sql`
      update account_invitations set attempts = attempts + 1 where id = ${id} returning attempts`);
    return { error: now.attempts < CODE_ATTEMPTS ? "joinCodeWrong" : "joinInvalid" };
  }
  const { rows: created } = await tx.execute(sql`
    insert into "user" (id, name, email, role, "preferredLanguage", "emailVerified", "createdAt", "updatedAt")
    values (${id}, ${name}, ${email}, ${role}, ${input.language}, false, now(), now())
    on conflict (email) do nothing returning id`);
  await tx.execute(sql`delete from account_invitations where id = ${id}`);
  if (!created.length) return { error: "joinRegistered" };
  await tx.execute(sql`
    insert into "account" (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
    values (${randomUUID()}, ${id}, 'credential', ${id}, ${await hashPassword(input.password)}, now(), now())`);
  await giveConsent(tx, id, DATA_PROCESSING_CONSENT, "invitation");
  if (role === "farmer") for (const choice of new Set(input.choices)) await giveConsent(tx, id, choice, "invitation");
  return { email };
}
