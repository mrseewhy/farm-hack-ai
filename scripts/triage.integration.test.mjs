// Database test: every case is ranked, timed, assigned and counted one way.
//
// It commits rows, deletes them, and refuses any database not on this computer.

import test from "node:test";
import assert from "node:assert/strict";

const url = process.env.DATABASE_URL;
const local = url && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
const skip = process.env.RUN_DB_INTEGRATION !== "1" ? "set RUN_DB_INTEGRATION=1 to run"
  : !local ? "needs a disposable local database" : false;

test("cases are ranked, timed, assigned and counted by one rule", { skip }, async (t) => {
  const [{ db }, { pool }, { assignCase, countCases, readCases }, { getOperationalSnapshot }, { sql }] = await Promise.all([
    import("@/lib/data/dal/db"), import("@/lib/auth"), import("@/lib/data/review-cases"),
    import("@/lib/health"), import("drizzle-orm"),
  ]);
  const run = `triage-${process.pid}-${Date.now()}`;
  const one = async (query) => (await db.execute(query)).rows[0];
  t.after(async () => {
    await db.execute(sql`delete from conversations where user_id = ${run}`);
    await db.execute(sql`delete from admin_audit_events where admin_id like ${run + "%"}`);
    await db.execute(sql`delete from "user" where id like ${run + "%"}`);
    await pool.end();
  });
  const start = await countCases();
  const { id: chat } = await one(sql`insert into conversations (user_id, title, language) values (${run}, 'T', 'English') returning id`);

  // Ids are set so that only the last one falls in the low-uncertainty sample.
  let next = 910_000_000;
  const answer = async (level, hoursAgo, { spreading = false, sampled = false } = {}) => {
    next += 10;
    const { id: message } = await one(sql`insert into messages (conversation_id, role, content, language) values (${chat}, 'user', 'Q', 'English') returning id`);
    return (await one(sql`insert into assessments (id, conversation_id, message_id, structured_result, model, spreading, created_at)
      values (${sampled ? next : next + 1}, ${chat}, ${message}, ${JSON.stringify({ uncertainty: { level } })}, 'm', ${spreading},
        now() - make_interval(hours => ${hoursAgo})) returning id`)).id;
  };
  const report = (id, source, reason = null, hoursAgo = 0) => db.execute(sql`insert into answer_reports (assessment_id, source, reason, created_at)
    values (${id}, ${source}, ${reason}, now() - make_interval(hours => ${hoursAgo})) on conflict do nothing`);
  const review = (id, decision, hoursAgo = 0) => db.execute(sql`insert into safety_reviews (assessment_id, admin_id, decision, notes, seen_report_id, created_at)
    values (${id}, ${run}, ${decision}, 'T', (select coalesce(max(id), 0) from answer_reports where assessment_id = ${id}),
      now() - make_interval(hours => ${hoursAgo}))`);
  const mine = () => readCases(sql`c.conversation_id = ${chat}`);
  const find = async (id) => (await mine()).find((item) => item.id === id);
  const hours = (minutes) => Math.round(minutes / 60);

  const quiet = await answer("low", 1);
  const sample = await answer("low", 1, { sampled: true });
  const medium = await answer("medium", 100);
  const lateMedium = await answer("medium", 200);
  const high = await answer("high", 1);
  const spreading = await answer("low", 2, { spreading: true });

  assert.equal(await find(quiet), undefined);
  assert.deepEqual((await find(sample)).reasons, ["sample"]);
  assert.deepEqual([(await find(spreading)).priority, hours((await find(spreading)).due_in)], [0, 22]);
  assert.deepEqual([(await find(high)).priority, hours((await find(high)).due_in)], [1, 71]);

  // A late routine case rises above routine ones, but not above urgent ones.
  assert.deepEqual((await mine()).map(({ id }) => id), [spreading, lateMedium, high, medium, sample]);
  assert.equal((await find(lateMedium)).overdue, true);

  // A new report of harm brings its own, faster clock. A repeat adds nothing.
  await report(medium, "report", "harmful");
  await report(medium, "report", "wrong");
  await report(medium, "feedback");
  let item = await find(medium);
  assert.deepEqual([item.priority, hours(item.due_in), item.reasons.toSorted()], [0, 24, ["feedback", "harmful", "medium"]]);
  assert.equal((await mine()).filter(({ id }) => id === medium).length, 1);
  await report(quiet, "report", "worse", 30);
  item = await find(quiet);
  assert.deepEqual([item.priority, item.overdue, hours(item.waiting)], [0, true, 30]);

  // The dashboard count, the list and the alert agree.
  const pending = (await mine()).filter((row) => row.pending);
  const counts = await countCases();
  assert.equal(counts.pending - start.pending, pending.length);
  assert.equal(counts.overdue - start.overdue, pending.filter((row) => row.overdue).length);
  assert.equal(counts.urgentOverdue - start.urgentOverdue, 1);
  assert.deepEqual((await getOperationalSnapshot()).overdueReviews,
    { total: counts.overdue, urgent: counts.urgentOverdue, unassigned: counts.unassignedOverdue });

  // Follow-up keeps the case open and restarts its clock. A decision closes it.
  await review(quiet, "needs_follow_up", 1);
  item = await find(quiet);
  assert.deepEqual([item.pending, item.overdue, hours(item.due_in)], [true, false, 23]);
  await review(quiet, "approved");
  item = await find(quiet);
  assert.deepEqual([item.pending, item.due_in, item.reasons], [false, null, ["worse"]]);
  await report(quiet, "feedback");
  item = await find(quiet);
  assert.deepEqual([item.pending, item.priority, item.reasons], [true, 1, ["feedback"]]);

  // Assignment: valid people only, two different ones, and no silent overwrite.
  const person = async (name, role) => {
    const id = `${run}-${name}`;
    await db.execute(sql`insert into "user" (id, name, email, "emailVerified", role, banned, "createdAt", "updatedAt")
      values (${id}, ${name}, ${id + "@e2e.test"}, true, ${role}, false, now(), now())`);
    return id;
  };
  const [ada, bola, farmer] = [await person("Ada", "manager"), await person("Bola", "admin"), await person("Chi", "farmer")];
  const nobody = { assignee: null, backup: null };
  const assign = (to, was) => db.transaction((tx) => assignCase(tx, ada, high, to, was));
  assert.match(await assign({ assignee: farmer, backup: null }, nobody), /no longer review/);
  assert.match(await assign({ assignee: ada, backup: ada }, nobody), /different person/);
  assert.match(await assign({ assignee: null, backup: ada }, nobody), /reviewer before/);
  const race = await Promise.all([
    assign({ assignee: ada, backup: bola }, nobody), assign({ assignee: bola, backup: ada }, nobody),
  ]);
  assert.equal(race.filter((error) => error === null).length, 1);
  assert.match(race.find((error) => error !== null), /Someone else/);
  assert.equal((await one(sql`select count(*)::int n from admin_audit_events where admin_id = ${ada} and action = 'assign_review'`)).n, 1);

  // A suspended reviewer leaves the case visibly unassigned.
  item = await find(high);
  await db.execute(sql`update "user" set banned = true where id = ${item.assignee}`);
  assert.equal((await find(high)).assignee, null);
  assert.equal((await find(high)).backup, item.backup);
});
