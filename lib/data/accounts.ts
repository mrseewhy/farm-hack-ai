import "server-only";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { sql } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { isTeam, staffReady } from "@/lib/roles";
import { db } from "./dal";
import type { Filters } from "./activity-feed";
import { CODE_ATTEMPTS } from "./invitations";
import { CHOICES, CONSENT_POLICY_VERSION, type Choice } from "@/lib/consent";

export type Directory = "farmers" | "admins";
export type Member = {
  id: string; name: string; email: string; role: "farmer" | "reviewer" | "manager" | "admin";
  banned: boolean; secondStep: boolean; created: string; version: string;
  /** Whether they accepted the current policy, and their optional choices. */
  accepted: boolean; choices: Choice[];
};
export type Invited = {
  id: string; name: string; email: string; role: Member["role"]; version: string;
  /** Resets the sign-in of an existing account instead of creating one. */
  recovery: boolean;
  expires: string; state: "waiting" | "expired" | "locked" | "stopped";
};

export async function readAccounts(directory: Directory, params: Filters) {
  const session = await auth.api.getSession({headers:await headers()});
  if (!session) redirect("/login");
  if (!staffReady(session.user)) redirect(isTeam(session.user.role) ? "/admin/dashboard" : "/chat");
  const admin = session.user.role === "admin";
  if (directory === "admins" && !admin) redirect("/admin/dashboard");
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 140) : "";
  const status = params.status === "active" || params.status === "banned" ? params.status : "all";
  const page = Math.min(100000, Math.max(1, Math.floor(Number(params.page)) || 1));
  const scope = directory === "farmers" ? sql`role = 'farmer'` : sql`role IN ('admin','manager','reviewer')`;
  const result = await db.execute<Member>(sql`
    SELECT id, name, email, role, banned, "twoFactorEnabled" IS TRUE AS "secondStep", "createdAt" AS created, xmin::text AS version,
      EXISTS (SELECT 1 FROM user_consents k WHERE k.user_id="user".id AND k.consent_key='data_processing'
        AND k.revoked_at IS NULL AND k.policy_version=${CONSENT_POLICY_VERSION}) AS accepted,
      ARRAY(SELECT DISTINCT k.consent_key FROM user_consents k WHERE k.user_id="user".id AND k.revoked_at IS NULL
        AND k.consent_key IN (${sql.join(CHOICES.map(c => sql`${c}`), sql`, `)})) AS choices
    FROM "user" WHERE ${scope}
    ${status === "all" ? sql`` : sql`AND banned = ${status === "banned"}`}
    ${q ? sql`AND (strpos(lower(name),lower(${q}))>0 OR strpos(lower(email),lower(${q}))>0)` : sql``}
    ORDER BY "createdAt" DESC,id DESC LIMIT 13 OFFSET ${(page - 1) * 12}
  `);
  // Search finds people who are waiting too. The other filters describe accounts.
  const invited = page > 1 || status !== "all" ? [] : (await db.execute<Invited>(sql`
    SELECT i.id, i.name, i.email, i.role, i.recovery, i.xmin::text AS version, i.expires_at AS expires,
      CASE WHEN i.attempts >= ${CODE_ATTEMPTS} THEN 'locked' WHEN i.expires_at <= now() THEN 'expired'
        WHEN u.id IS NULL OR u.banned OR NOT (u.role='admin' OR (u.role='manager' AND i.role='farmer')) THEN 'stopped'
        ELSE 'waiting' END AS state
    FROM account_invitations i LEFT JOIN "user" u ON u.id=i.invited_by
    WHERE ${directory === "farmers" ? sql`i.role = 'farmer'` : sql`i.role IN ('admin','manager','reviewer')`}
    ${q ? sql`AND (strpos(lower(i.name),lower(${q}))>0 OR strpos(lower(i.email),lower(${q}))>0)` : sql``}
    ORDER BY i.sent_at DESC, i.id LIMIT 100
  `)).rows;
  return { invited, directory, admin, me:session.user.id, q, status, page,
    members:result.rows.slice(0,12), more:result.rows.length>12 };
}
