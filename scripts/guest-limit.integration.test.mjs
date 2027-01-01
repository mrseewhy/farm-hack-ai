// Database test: guest limits hold under a rush, and nothing outstays its time.
//
// Commits rows, deletes them, and refuses any database not on this computer.

import test from "node:test";
import assert from "node:assert/strict";

const url = process.env.DATABASE_URL;
const local = url && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
const skip = process.env.RUN_DB_INTEGRATION !== "1" ? "set RUN_DB_INTEGRATION=1 to run"
  : !local ? "needs a disposable local database" : false;

test("guest limits, their expiry, and the sign-in cleanup", { skip }, async (t) => {
  const [{ db }, { pool }, limit, { runRetentionCleanup }, { sql }] = await Promise.all([
    import("@/lib/data/dal/db"), import("@/lib/auth"), import("@/lib/data/guest-limit"), import("@/lib/retention-service"), import("drizzle-orm"),
  ]);
  const run = `limit-${process.pid}-${Date.now()}`;
  process.env.GUEST_QUESTIONS_PER_NETWORK = "10";
  process.env.GUEST_QUESTIONS_PER_DAY = "25";
  const rows = async (query) => (await db.execute(query)).rows;
  await db.execute(sql`delete from guest_slots`);
  await db.execute(sql`delete from guest_refusals`);
  t.after(async () => {
    await db.execute(sql`delete from guest_slots`);
    await db.execute(sql`delete from guest_refusals`);
    await db.execute(sql`delete from activity_events where user_id = ${run}`);
    await db.execute(sql`delete from "user" where id = ${run}`);
    await pool.end();
  });
  const take = (key) => db.transaction((tx) => limit.takeGuestSlot(tx, key));
  const rush = async (key, size) => {
    const results = await Promise.all(Array.from({ length: size }, () => take(key)));
    return [results.filter((slot) => slot.id).length, [...new Set(results.map((slot) => slot.refused).filter(Boolean))]];
  };

  // Fifteen at once on one connection: ten places. Another connection is unaffected.
  assert.deepEqual(await rush("market", 15), [10, ["network"]]);
  assert.deepEqual(await rush("village", 9), [9, []]);
  // Six are left in the day, whoever asks. Each connection is still under its own limit.
  assert.deepEqual(await rush("town", 9), [6, ["full"]]);
  assert.equal(await limit.guestRefusal("new"), "full");
  assert.equal(await limit.guestRefusal("market"), "network");

  // After 24 hours the places are free, and the codes are gone at the next hourly run.
  await db.execute(sql`update guest_slots set created_at = now() - interval '24 hours 1 minute' where network_key = 'market'`);
  assert.equal(await limit.guestRefusal("market"), null);
  await limit.dropOldGuestSlots();
  assert.deepEqual(await rows(sql`select network_key as key, count(*)::int as n from guest_slots group by 1 order by 1`), [{ key: "town", n: 6 }, { key: "village", n: 9 }]);

  // Refusals are only totals.
  await Promise.all(["network", "network", "full", "used"].map(limit.countRefusal));
  assert.deepEqual(await limit.guestUse(), { asked: 15, used: 1, network: 2, full: 1, limit: 25 });
  assert.deepEqual((await rows(sql`select column_name as name from information_schema.columns where table_name = 'guest_refusals' order by 1`)).map(({ name }) => name), ["count", "day", "reason"]);

  // No address is kept for guests anywhere, and expired sign-ins go daily.
  assert.equal((await rows(sql`select 1 from information_schema.columns where table_schema = 'public' and data_type = 'inet'`)).length, 0);
  await db.execute(sql`insert into "user" (id, name, email, "emailVerified", role, banned, "createdAt", "updatedAt")
    values (${run}, 'Ada', ${run + "@e2e.test"}, true, 'farmer', false, now(), now())`);
  for (const [id, ends] of [["old", "-3 days"], ["live", "3 days"]]) {
    await db.execute(sql`insert into "session" (id, "userId", token, "expiresAt", "createdAt", "updatedAt", "ipAddress", "userAgent")
      values (${run + id}, ${run}, ${run + id}, now() + ${ends}::interval, now(), now(), '192.0.2.1', 'Phone')`);
  }
  await runRetentionCleanup();
  assert.deepEqual((await rows(sql`select id from "session" where "userId" = ${run}`)).map(({ id }) => id), [run + "live"]);
  // The activity log says when the sign-in ended, not when it was cleaned up.
  const [ended] = await rows(sql`select round(extract(epoch from now() - created_at) / 86400)::int as days from activity_events where user_id = ${run} and action = 'session_ended'`);
  assert.equal(ended.days, 3);
  await db.execute(sql`delete from "session" where id = ${run + "live"}`);
  assert.equal((await rows(sql`select 1 from activity_events where user_id = ${run} and action = 'session_ended' and created_at > now() - interval '1 minute'`)).length, 1);
});
