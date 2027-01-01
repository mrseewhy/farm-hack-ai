// Database test: a problem is told to someone, again if that fails, and to the
// backup if nobody takes it. No email or webhook leaves this computer.

import test from "node:test";
import assert from "node:assert/strict";

const url = process.env.DATABASE_URL;
const local = url && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
const skip = process.env.RUN_DB_INTEGRATION !== "1" ? "set RUN_DB_INTEGRATION=1 to run"
  : !local ? "needs a disposable local database" : false;

test("a failed delivery is tried again, and an urgent alert nobody takes reaches the backup", { skip }, async (t) => {
  const [{ db }, { pool }, { checkService, openAlerts }, { runScheduled, lastRuns }, { savePrompt }, { createMessageSchema }, { sql }] = await Promise.all([
    import("@/lib/data/dal/db"), import("@/lib/auth"), import("@/lib/service-alerts"), import("@/lib/scheduled"),
    import("@/lib/data/prompt"), import("@/lib/data/validation/chat"), import("drizzle-orm"),
  ]);
  const run = `alerts-${process.pid}-${Date.now()}`;
  const env = { RESEND_API_KEY: "re_test", EMAIL_FROM: "Vunata <alerts@e2e.test>", ALERT_EMAIL_TO: "", ALERT_WEBHOOK_URL: "" };
  const before = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, env);
  const clear = async () => {
    for (const table of ["operational_alerts", "scheduled_runs", "service_operators", "photo_deletions", "retention_runs"]) await db.execute(sql`delete from ${sql.identifier(table)}`);
    await db.execute(sql`delete from conversations where user_id like ${run + "%"}`);
    await db.execute(sql`delete from assessment_usage where user_id like ${run + "%"}`);
    await db.execute(sql`delete from "user" where id like ${run + "%"}`);
  };
  await clear();
  t.after(async () => {
    for (const [key, value] of Object.entries(before)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
    await clear();
    await pool.end();
  });
  for (const name of ["operator", "backup"]) {
    await db.execute(sql`insert into "user" (id, name, email, "emailVerified", role, banned, "createdAt", "updatedAt")
      values (${`${run}-${name}`}, ${name}, ${`${run}-${name}@e2e.test`}, true, 'manager', false, now(), now())`);
    await db.execute(sql`insert into service_operators (duty, user_id, set_by) values (${name}, ${`${run}-${name}`}, 'test')`);
  }
  let working = true;
  const mail = [];
  t.mock.method(globalThis, "fetch", async (_address, { body }) => {
    if (!working) return new Response(JSON.stringify({ name: "error", message: "mail is down" }), { status: 500 });
    mail.push(JSON.parse(body));
    return new Response(JSON.stringify({ id: "sent" }), { status: 200, headers: { "content-type": "application/json" } });
  });
  const sent = () => mail.splice(0).map(({ to, text }) => [to.map((address) => address.replace(`${run}-`, "").split("@")[0]), /photo file/.test(text), /Nobody has taken/.test(text)]);
  const mine = async () => (await openAlerts()).filter(({ message }) => message.includes("photo file"));
  const later = (hours) => db.execute(sql`update operational_alerts set send_at = send_at - ${hours} * interval '1 hour', created_at = created_at - ${hours} * interval '1 hour'`);

  // A photo that storage will not delete. The first email fails.
  await db.execute(sql`insert into photo_deletions (public_id, attempts, next_try_at, created_at) values (${run}, 3, now() + interval '9 days', now() - interval '2 days')`);
  working = false;
  const first = await checkService();
  assert.deepEqual([first.ok, first.delivered], [false, false]);
  assert.match(first.deliveryError, /mail is down/);
  assert.deepEqual((await mine()).map(({ severity, delivered, takenBy }) => [severity, delivered, takenBy]), [["critical", false, null]]);

  // The next hourly check sends it, to the operator only. Two checks at once send one email.
  working = true;
  await later(1);
  await Promise.all([checkService(), checkService()]);
  const delivered = sent();
  assert.equal(delivered.filter(([, photo]) => photo).length, 1);
  assert.deepEqual(delivered.find(([, photo]) => photo), [["operator"], true, false]);
  assert.equal((await mine())[0].delivered, true);

  // Not repeated each hour. After two hours with no reply it goes to the backup, once.
  await checkService();
  assert.deepEqual(sent(), []);
  await later(1);
  // The backup's email fails too, so it is not marked as told.
  working = false;
  assert.deepEqual((await checkService()).escalated, []);
  working = true;
  assert.ok((await checkService()).escalated.includes("photos_not_deleted"));
  assert.deepEqual(sent(), [[["backup"], true, true]]);
  await checkService();
  assert.deepEqual(sent(), []);

  // Someone is on it. It is still repeated each day, because it is not fixed.
  await db.execute(sql`update operational_alerts set taken_by = ${run + "-backup"}, taken_at = now()`);
  await later(25);
  await checkService();
  assert.deepEqual(sent().map(([to]) => to), [["operator"]]);

  // Fixed. It closes by itself, and the same problem later is a new alert.
  await db.execute(sql`delete from photo_deletions`);
  await checkService();
  assert.deepEqual(await mine(), []);
  await db.execute(sql`insert into photo_deletions (public_id, attempts, next_try_at, created_at) values (${run}, 3, now() + interval '9 days', now() - interval '2 days')`);
  await checkService();
  assert.deepEqual((await mine()).map(({ takenBy }) => takenBy), [null]);
  sent();

  // Someone who has left staff is not emailed, and with nowhere to send, nobody is told it was.
  await db.execute(sql`update "user" set banned = true where id like ${run + "%"}`);
  await later(30);
  const nobody = await checkService();
  assert.deepEqual([nobody.delivered, sent()], [false, []]);
  assert.match(nobody.deliveryError, /Nowhere to send/);

  // A missed schedule and a job that breaks.
  await runScheduled("health", async () => 1);
  await assert.rejects(runScheduled("retry", async () => { throw new Error("broken"); }), /broken/);
  assert.deepEqual(await lastRuns(), [{ job: "health", hours: 0, ok: true }, { job: "retry", hours: 0, ok: false }]);
  await db.execute(sql`update scheduled_runs set started_at = now() - interval '31 hours' where job = 'health'`);
  const { open } = await checkService();
  assert.ok(open.includes("schedule_health") && open.includes("schedule_retry"));

  // A question is counted once however it is retried, and stays counted without its chat.
  const ask = () => db.transaction((tx) => savePrompt(tx, `${run}-farmer`, createMessageSchema.parse({ conversationId: null, role: "user", content: "Spots" })));
  await db.execute(sql`insert into "user" (id, name, email, "emailVerified", role, banned, "createdAt", "updatedAt") values (${run + "-farmer"}, 'F', ${run + "@e2e.test"}, true, 'farmer', false, now(), now())`);
  const { message, conversation } = await ask();
  await ask();
  const metric = async (id) => (await db.execute(sql`select first, channel, message_id is null as gone, ready_at is not null as ready from question_metrics where id = ${id}`)).rows[0];
  const { rows: [{ id }] } = await db.execute(sql`select id from question_metrics where message_id = ${message.id}`);
  assert.deepEqual(await metric(id), { first: true, channel: "account", gone: false, ready: true });
  await db.execute(sql`delete from conversations where id = ${conversation.id}`);
  assert.deepEqual(await metric(id), { first: true, channel: "account", gone: true, ready: true });
  await db.execute(sql`delete from question_metrics where id = ${id}`);
});
