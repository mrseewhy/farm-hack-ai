import "server-only";

import { staffReady } from "@/lib/roles";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { sql } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "./dal";
import { aboutAnswer, aboutChat, categories, type ActivityCategory } from "./activity";

export type Filters = Record<string, string | string[] | undefined>;
type Entry = {
  id: number; role: string; action: string; targetId: number | null; at: Date;
  /** The chat this was about, for staff. Null once it is deleted. */
  chat: string | null;
  subject: string | null; actor: string | null; name: string | null; email: string | null;
};

const size = 15;
const clean = (v: Filters[string]) => typeof v === "string" ? v.trim().slice(0, 160) : "";

export async function activityFeed(route: "profile" | "admin", filters: Filters) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const { user } = session;
  const staff = staffReady(user);
  const admin = staff && user.role === "admin";
  if (route === "admin" && !staff) redirect("/profile/activity");
  if (route === "profile" && staff) redirect("/admin/activity?view=mine");
  const platform = admin && route === "admin" && filters.view !== "mine";
  const actor = platform ? clean(filters.user) : "";
  const query = platform && !actor ? clean(filters.q) : "";
  const group = clean(filters.category);
  const category = Object.hasOwn(categories, group) ? group as ActivityCategory : "";
  const range = clean(filters.days);
  const days = ["1", "7", "30"].includes(range) ? Number(range) : 365;
  const page = Math.min(1000000, Math.max(1, Math.trunc(Number(clean(filters.page))) || 1));
  // Always bind a personal feed to the verified session. Only the platform
  // view joins the account directory or accepts a user selection.
  const clauses = [sql`e.created_at >= now() - make_interval(days => ${days}::int)`];
  if (!platform) clauses.push(sql`e.user_id = ${user.id}`);
  if (actor) clauses.push(sql`e.user_id = ${actor}`);
  if (query) clauses.push(sql`(strpos(lower(u.name),lower(${query})) > 0
    OR strpos(lower(u.email),lower(${query})) > 0)`);
  if (category) clauses.push(sql`e.action IN (${sql.join(categories[category].map(code => sql`${code}`), sql`, `)})`);
  const fields = platform ? sql`u.name, u.email, e.user_id AS actor,
    coalesce(s.name,
      CASE WHEN e.action IN ('invite_farmer','invite_staff','cancel_invite') THEN 'Invitation · ' ELSE 'Former account · ' END
      || right(e.subject_id, 8)) AS subject` : sql`null AS name, null AS email, null AS actor, null AS subject`;
  const join = platform ? sql`LEFT JOIN "user" u ON e.user_id = u.id LEFT JOIN "user" s ON s.id = e.subject_id` : sql``;
  const result = await db.execute<Entry>(sql`
    SELECT e.id, e.action, e.role, e.target_id AS "targetId", e.created_at AS at, ${fields},
      ${staff ? sql`(select c.public_id from conversations c where c.id = case
        when e.action = 'question' then (select m.conversation_id from messages m where m.id = e.target_id)
        when e.action in (${sql.join(aboutAnswer.map((code) => sql`${code}`), sql`, `)}) then (select a.conversation_id from assessments a where a.id = e.target_id)
        when e.action in (${sql.join(aboutChat.map((code) => sql`${code}`), sql`, `)}) then e.target_id end)` : sql`null`} AS chat
    FROM activity_events e ${join}
    WHERE ${sql.join(clauses, sql` AND `)}
    ORDER BY e.created_at DESC, e.id DESC LIMIT ${size + 1} OFFSET ${(page - 1) * size}
  `);
  // Keep the selected account visible when filters produce an empty page.
  const selected = actor && !result.rows.length
    ? (await db.execute<{email:string}>(sql`SELECT email FROM "user" WHERE id = ${actor}`)).rows[0]?.email
    : result.rows[0]?.email;
  return {
    selected, staff, admin, platform, actor, query, category, days, page, language: user.preferredLanguage ?? "English",
    rows: result.rows.slice(0, size).map(r => ({ ...r, at: new Date(r.at) })), more: result.rows.length > size,
  };
}
