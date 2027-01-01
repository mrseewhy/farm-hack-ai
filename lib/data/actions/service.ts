"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { SCHEDULES, type ScheduledJob } from "@/lib/alerts";
import { db } from "@/lib/data/dal";
import { adminAuditEvents } from "@/lib/data/dal/schema";
import { getRequestSession } from "@/lib/request-session";
import { staffReady } from "@/lib/roles";
import { lastRuns } from "@/lib/scheduled";
import { openAlerts } from "@/lib/service-alerts";

async function staff() {
  const session = await getRequestSession();
  if (!session?.user) redirect("/login");
  return staffReady(session.user) ? session.user : null;
}

const refused = { error: "You can’t do that with this account." };

/** Open alerts, who is on duty, how long answers take and when the jobs last ran. */
export async function getServiceStatus() {
  if (!await staff()) redirect("/chat");
  const spread = (name: string, value: ReturnType<typeof sql>) => sql`
    percentile_cont(0.5) within group (order by ${value})::float as ${sql.identifier(`${name}_half`)},
    percentile_cont(0.95) within group (order by ${value})::float as ${sql.identifier(`${name}_slow`)}`;
  const between = (from: string, to: string) => sql`extract(epoch from ${sql.identifier(to)} - ${sql.identifier(from)}) * 1000`;
  const [alerts, runs, { rows: duty }, { rows: people }, { rows: [time] }] = await Promise.all([
    openAlerts(), lastRuns(),
    db.execute<{ duty: "operator" | "backup"; userId: string }>(sql`select duty, user_id as "userId" from service_operators`),
    db.execute<{ id: string; name: string }>(sql`select id, name from "user" where role in ('manager', 'admin') and not banned order by lower(name), id`),
    db.execute<Record<string, number | null>>(sql`
      select count(*)::int as asked, count(answered_at)::int as answered, count(visible_ms)::int as seen,
        ${spread("visible", sql`visible_ms`)}, ${spread("photo", sql`case when ready_at - asked_at > interval '0.2 seconds' then ${between("asked_at", "ready_at")} end`)},
        ${spread("turn", between("ready_at", "started_at"))}, ${spread("ai", between("started_at", "answered_at"))},
        ${spread("screen", sql`greatest(visible_ms - ${between("asked_at", "answered_at")}, 0)`)}
      from question_metrics where asked_at > now() - interval '7 days'`),
  ]);
  const at = (name: string) => ({ half: time[`${name}_half`], slow: time[`${name}_slow`] });
  const holder = (name: string) => people.find(({ id }) => id === duty.find((row) => row.duty === name)?.userId)?.id ?? "";
  return {
    alerts, people, operator: holder("operator"), backup: holder("backup"),
    schedules: (Object.keys(SCHEDULES) as ScheduledJob[]).map((job) => ({ label: SCHEDULES[job].label, hours: runs.find((run) => run.job === job)?.hours ?? null })),
    timing: {
      asked: Number(time.asked), answered: Number(time.answered), seen: Number(time.seen), visible: at("visible"),
      steps: [
        { label: "Uploading a photo", ...at("photo") }, { label: "Waiting to start", ...at("turn") },
        { label: "AI answer", ...at("ai") }, { label: "Sending and showing", ...at("screen") },
      ],
    },
  };
}
export type ServiceStatus = Awaited<ReturnType<typeof getServiceStatus>>;

/** "I'm on it." Stops the alert going to the backup. It closes by itself once the problem is gone. */
export async function takeAlert(id: number): Promise<{ error?: string }> {
  const user = await staff();
  if (!user) return refused;
  if (!z.number().int().positive().safeParse(id).success) return refused;
  const { rowCount } = await db.execute(sql`
    update operational_alerts set taken_by = ${user.id}, taken_at = now() where id = ${id} and open and taken_at is null`);
  revalidatePath("/admin/dashboard");
  return rowCount ? {} : { error: "Someone has already taken this, or it is fixed." };
}

/** Choose who gets service alerts, and who gets one nobody has taken. */
export async function setOperators(operator: string, backup: string): Promise<{ error?: string }> {
  const user = await staff();
  if (!user || user.role !== "admin") return refused;
  const chosen = z.object({ operator: z.string().max(200), backup: z.string().max(200) }).safeParse({ operator, backup });
  if (!chosen.success) return refused;
  if (!operator && backup) return { error: "Choose an operator first." };
  if (operator && operator === backup) return { error: "Choose two different people." };
  const saved = await db.transaction(async (tx) => {
    for (const [duty, id] of [["operator", operator], ["backup", backup]]) {
      if (!id) {
        await tx.execute(sql`delete from service_operators where duty = ${duty}`);
        continue;
      }
      const { rowCount } = await tx.execute(sql`
        insert into service_operators (duty, user_id, set_by) select ${duty}, id, ${user.id} from "user"
        where id = ${id} and role in ('manager', 'admin') and not banned
        on conflict (duty) do update set user_id = excluded.user_id, set_by = excluded.set_by, updated_at = now()`);
      if (!rowCount) tx.rollback();
    }
    await tx.insert(adminAuditEvents).values({ adminId: user.id, action: "set_operators", targetType: "service", targetId: "operators", metadata: JSON.stringify({ operator, backup }) });
    return true;
  }).catch(() => false);
  revalidatePath("/admin/dashboard");
  return saved ? {} : { error: "Couldn’t save this. Refresh the page and try again." };
}
