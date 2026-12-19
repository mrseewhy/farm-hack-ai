import "server-only";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { sql } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { isStaff } from "@/lib/roles";
import { db } from "./dal";
import type { Filters } from "./activity-feed";

export type Directory = "farmers" | "admins";
export type Member = {
  id: string; name: string; email: string; role: "farmer" | "manager" | "admin";
  banned: boolean; created: string; version: string;
};

export async function readAccounts(directory: Directory, params: Filters) {
  const session = await auth.api.getSession({headers:await headers()});
  if (!session) redirect("/login");
  if (!isStaff(session.user.role)) redirect("/chat");
  const admin = session.user.role === "admin";
  if (directory === "admins" && !admin) redirect("/admin/dashboard");
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 140) : "";
  const status = params.status === "active" || params.status === "banned" ? params.status : "all";
  const page = Math.min(100000, Math.max(1, Math.floor(Number(params.page)) || 1));
  const scope = directory === "farmers" ? sql`role = 'farmer'` : sql`role IN ('admin','manager')`;
  const result = await db.execute<Member>(sql`
    SELECT id, name, email, role, banned, "createdAt" AS created, xmin::text AS version
    FROM "user" WHERE ${scope}
    ${status === "all" ? sql`` : sql`AND banned = ${status === "banned"}`}
    ${q ? sql`AND (strpos(lower(name),lower(${q}))>0 OR strpos(lower(email),lower(${q}))>0)` : sql``}
    ORDER BY "createdAt" DESC,id DESC LIMIT 13 OFFSET ${(page - 1) * 12}
  `);
  return { directory, admin, me:session.user.id, q, status, page,
    members:result.rows.slice(0,12), more:result.rows.length>12 };
}
