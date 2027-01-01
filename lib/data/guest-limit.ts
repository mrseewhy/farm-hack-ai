import { sql } from "drizzle-orm";
import { GUEST_WINDOW_HOURS, guestLimits } from "@/lib/guest-limit";
import { db } from "./dal/db";

type Tx = Pick<typeof db, "execute">;
export type GuestRefusal = "used" | "network" | "full";

const recent = sql`created_at > now() - make_interval(hours => ${GUEST_WINDOW_HOURS})`;

/** Why this connection cannot ask now, or null when it can. */
export async function guestRefusal(key: string, tx: Tx = db): Promise<Exclude<GuestRefusal, "used"> | null> {
  const { rows: [count] } = await tx.execute<{ total: number; network: number }>(sql`
    select count(*)::int as total, count(*) filter (where network_key = ${key})::int as network from guest_slots where ${recent}`);
  const limits = guestLimits();
  return count.network >= limits.network ? "network" : count.total >= limits.total ? "full" : null;
}

/** Take a place for this question, in the transaction that saves it. */
export async function takeGuestSlot(tx: Tx, key: string): Promise<{ id: number } | { refused: "network" | "full" }> {
  // One at a time, so two questions cannot share the last place.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('vunata-guest-slots', 0))`);
  const refused = await guestRefusal(key, tx);
  if (refused) return { refused };
  const { rows: [slot] } = await tx.execute<{ id: number }>(sql`insert into guest_slots (network_key) values (${key}) returning id`);
  return slot;
}

/** Forget the codes that no longer count. Runs every hour. */
export async function dropOldGuestSlots() {
  await db.execute(sql`delete from guest_slots where not (${recent})`);
}

/** A daily total for each reason. Nothing about the person is kept. */
export async function countRefusal(reason: GuestRefusal) {
  await db.execute(sql`
    insert into guest_refusals (day, reason, count) values ((now() at time zone 'Africa/Lagos')::date, ${reason}, 1)
    on conflict (day, reason) do update set count = guest_refusals.count + 1`);
}

/** For the staff dashboard. */
export async function guestUse() {
  const { rows: [row] } = await db.execute<{ asked: number; used: number; network: number; full: number }>(sql`
    select (select count(*)::int from guest_slots where ${recent}) as asked,
      coalesce(sum(count) filter (where reason = 'used'), 0)::int as used,
      coalesce(sum(count) filter (where reason = 'network'), 0)::int as network,
      coalesce(sum(count) filter (where reason = 'full'), 0)::int as full
    from guest_refusals where day > (now() at time zone 'Africa/Lagos')::date - 7`);
  return { ...row, limit: guestLimits().total };
}
