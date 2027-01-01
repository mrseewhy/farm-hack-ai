import { sql } from "drizzle-orm";
import type { ScheduledJob } from "@/lib/alerts";
import { db } from "@/lib/data/dal/db";

/** Run a scheduled job and note when it started and how it ended. A run cut off half way has no end. */
export async function runScheduled<T>(job: ScheduledJob, work: () => Promise<T>): Promise<T> {
  await db.execute(sql`insert into scheduled_runs (job, started_at) values (${job}, now())
    on conflict (job) do update set started_at = now(), finished_at = null, ok = null`);
  const end = (ok: boolean) => db.execute(sql`update scheduled_runs set finished_at = now(), ok = ${ok} where job = ${job}`);
  try {
    const result = await work();
    await end(true);
    return result;
  } catch (error) {
    await end(false).catch(() => {});
    throw error;
  }
}

/** Jobs that have never run are left out. */
export async function lastRuns() {
  const { rows } = await db.execute<{ job: string; hours: number; ok: boolean | null }>(sql`
    select job, floor(extract(epoch from now() - started_at) / 3600)::int as hours, ok from scheduled_runs order by job`);
  return rows;
}
