"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/data/dal";
import { adminAuditEvents, serviceCosts } from "@/lib/data/dal/schema";
import { getResults } from "@/lib/data/results";
import { getRequestSession } from "@/lib/request-session";
import { findChat } from "@/lib/data/public-chat";
import { COST_KINDS, PERIODS, STAFFED_LANGUAGES, STAFFED_RESULTS, type CostKind, type StaffedResult } from "@/lib/results";
import { staffReady } from "@/lib/roles";

async function staff() {
  const session = await getRequestSession();
  if (!session?.user) redirect("/login");
  if (!staffReady(session.user)) redirect("/chat");
  return session.user;
}

export async function getServiceResults(days: number) {
  const user = await staff();
  const period = PERIODS.find((value) => value === days) ?? 7;
  const [results, { rows: entries }] = await Promise.all([getResults(period), db.execute<{ id: number; day: string; kind: CostKind; naira: number; minutes: number | null; note: string }>(sql`
    select id, day::text, kind, naira, minutes, note from service_costs order by day desc, id desc limit 30`)]);
  return { ...results, period, entries, canEdit: user.role === "admin" };
}

const costSchema = z.object({
  day: z.iso.date(),
  kind: z.enum(Object.keys(COST_KINDS) as CostKind[]),
  naira: z.coerce.number().int().min(0).max(2_000_000_000),
  minutes: z.union([z.literal("").transform(() => null), z.coerce.number().int().min(0).max(100_000)]),
  note: z.string().trim().max(200),
});

const lagosToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date());

const staffedSchema = z.object({
  day: z.iso.date(), language: z.enum(STAFFED_LANGUAGES), result: z.enum(Object.keys(STAFFED_RESULTS) as StaffedResult[]),
  minutes: z.coerce.number().int().min(0).max(1440), reference: z.string().trim().max(40),
  agreed: z.literal("on"), confirmed: z.literal("on").optional(),
});

/** Write down one WhatsApp question that a person dealt with. Managers can do this too. */
export async function addStaffedAnswer(form: FormData): Promise<{ error?: string }> {
  const user = await staff();
  const parsed = staffedSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success || parsed.data.day > lagosToday()) return { error: "Check the date and minutes, and that the grower agreed." };
  const { reference, confirmed, day, language, result, minutes } = parsed.data;
  if (reference && !confirmed) return { error: "Ask the grower to describe the question in that chat before you link it." };
  const conversationId = reference ? await findChat(reference) : null;
  if (reference && !conversationId) return { error: "No chat has that number. Leave it empty if you are not sure." };
  await db.transaction(async (tx) => {
    const { rows: [{ id }] } = await tx.execute<{ id: number }>(sql`insert into staffed_answers (day, language, result, minutes, conversation_id, added_by)
      values (${day}, ${language}, ${result}, ${minutes}, ${conversationId}, ${user.id}) returning id`);
    await tx.insert(adminAuditEvents).values({ adminId: user.id, action: "add_staffed_answer", targetType: "staffed_answer", targetId: String(id), metadata: JSON.stringify({ result, linked: !!conversationId }) });
  });
  revalidatePath("/admin/results");
  return {};
}

/** Administrators only. Returned errors, because Next hides thrown ones. */
export async function addCost(form: FormData): Promise<{ error?: string }> {
  const user = await staff();
  if (user.role !== "admin") return { error: "Only an administrator can add costs." };
  const parsed = costSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success || parsed.data.day > lagosToday()) return { error: "Check the date, type and amount. Use whole naira." };
  await db.transaction(async (tx) => {
    const [{ id }] = await tx.insert(serviceCosts).values({ ...parsed.data, addedBy: user.id }).returning({ id: serviceCosts.id });
    await tx.insert(adminAuditEvents).values({ adminId: user.id, action: "add_cost", targetType: "cost", targetId: String(id), metadata: JSON.stringify({ kind: parsed.data.kind, naira: parsed.data.naira }) });
  });
  revalidatePath("/admin/results");
  return {};
}

export async function deleteCost(id: number): Promise<{ error?: string }> {
  const user = await staff();
  if (user.role !== "admin" || !z.number().int().positive().safeParse(id).success) return { error: "Only an administrator can delete costs." };
  await db.transaction(async (tx) => {
    const { rows: [gone] } = await tx.execute<{ kind: string; naira: number }>(sql`delete from service_costs where id = ${id} returning kind, naira`);
    if (gone) await tx.insert(adminAuditEvents).values({ adminId: user.id, action: "delete_cost", targetType: "cost", targetId: String(id), metadata: JSON.stringify(gone) });
  });
  revalidatePath("/admin/results");
  return {};
}
