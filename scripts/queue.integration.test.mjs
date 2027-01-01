// Database test: each page of the staff queue holds the right cases, in order.
// Commits rows, deletes them, and refuses any database not on this computer.

import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";

const url = process.env.DATABASE_URL;
const local = url && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
const skip = process.env.RUN_DB_INTEGRATION !== "1" ? "set RUN_DB_INTEGRATION=1 to run"
  : !local ? "needs a disposable local database" : false;

test("the app carries on after the database closes an idle connection", { skip }, async (t) => {
  const { pool } = await import("@/lib/auth");
  const logged = t.mock.method(console, "error", () => {});
  const { rows: [{ pid }] } = await pool.query("select pg_backend_pid() as pid");
  const other = new pg.Client({ connectionString: url });
  await other.connect();
  t.after(() => other.end());
  const closed = new Promise((resolve) => pool.once("error", resolve));
  await other.query("select pg_terminate_backend($1)", [pid]);
  await closed;
  assert.match(logged.mock.calls[0].arguments[0], /Idle database connection closed/);
  assert.notEqual((await pool.query("select pg_backend_pid() as pid")).rows[0].pid, pid);
});

test("queue pages match the full list, with the right totals and newest decision", { skip }, async (t) => {
  const [{ db }, { pool }, { QUEUE_PAGE, countCases, queuePage, readCases, reviewerCase }, { sql }] = await Promise.all([
    import("@/lib/data/dal/db"), import("@/lib/auth"), import("@/lib/data/review-cases"), import("drizzle-orm"),
  ]);
  const run = `queue-${process.pid}-${Date.now()}`;
  const [ada, bola] = [`${run}-ada`, `${run}-bola`];
  t.after(async () => {
    await db.execute(sql`delete from conversations where user_id = ${run}`);
    await db.execute(sql`delete from "user" where id like ${run + "%"}`);
    await pool.end();
  });
  for (const id of [ada, bola]) await db.execute(sql`insert into "user" (id, name, email, "emailVerified", role, banned, "createdAt", "updatedAt")
    values (${id}, ${id}, ${id + "@e2e.test"}, true, 'reviewer', false, now(), now())`);
  // 120 answers: every mix of uncertainty, age, report, decision and reviewer.
  await db.execute(sql`insert into conversations (user_id, title) select ${run}, g::text from generate_series(1, 120) g`);
  await db.execute(sql`insert into messages (conversation_id, role, content) select id, 'user', 'Spots' from conversations where user_id = ${run}`);
  await db.execute(sql`insert into assessments (conversation_id, message_id, model, spreading, created_at, structured_result)
    select c.id, m.id, 'test', c.title::int % 13 = 0, (now() at time zone 'UTC') - c.title::int * interval '5 hours',
      json_build_object('observedSigns', json_build_array('Sign ' || c.title), 'possibleCauses', json_build_array('Cause'), 'uncertainty', json_build_object('level', (array['low', 'medium', 'high'])[1 + c.title::int % 3]))::text
    from conversations c join messages m on m.conversation_id = c.id where c.user_id = ${run}`);
  const ours = sql`from assessments a join conversations c on c.id = a.conversation_id where c.user_id = ${run}`;
  await db.execute(sql`insert into safety_reviews (assessment_id, admin_id, decision, notes, created_at)
    select a.id, ${ada}, 'needs_follow_up', 'First', a.created_at + interval '1 hour' ${ours} and c.title::int % 2 = 0`);
  await db.execute(sql`insert into safety_reviews (assessment_id, admin_id, decision, notes, created_at)
    select a.id, ${ada}, 'approved', 'Second', a.created_at + interval '2 hours' ${ours} and c.title::int % 4 = 0`);
  await db.execute(sql`insert into answer_reports (assessment_id, source, reason) select a.id, 'report', 'harmful' ${ours} and c.title::int % 20 = 0`);
  await db.execute(sql`insert into review_assignments (assessment_id, assignee_id, backup_id, assigned_by)
    select a.id, case when c.title::int % 10 = 1 then ${ada} else ${bola} end, case when c.title::int % 10 = 1 then ${bola} else ${ada} end, 'test' ${ours} and c.title::int % 5 = 1`);

  const pages = async (person, view, outside) => {
    const first = await queuePage(person, view, 1, outside);
    const all = [first];
    for (let page = 2; page <= first.pages; page += 1) all.push(await queuePage(person, view, page, outside));
    assert.ok(all.every(({ items, total, page, pages: count }, index) => total === first.total && count === first.pages && page === index + 1
      && items.length === (index + 1 < count ? QUEUE_PAGE : first.total - QUEUE_PAGE * index)), "every page but the last is full");
    return { ...first, items: all.flatMap(({ items }) => items) };
  };
  const ids = (rows) => rows.map(({ id }) => id);
  const everything = await readCases();

  const pending = await pages(ada, "pending");
  assert.deepEqual(ids(pending.items), ids(everything.filter((item) => item.pending)));
  const counts = await countCases();
  assert.deepEqual([pending.total, pending.overdue], [counts.pending, counts.overdue]);

  const mine = await pages(ada, "mine");
  assert.deepEqual(ids(mine.items), ids(everything.filter((item) => item.pending && (item.assignee === ada || (item.backup === ada && item.overdue)))));
  assert.ok(mine.total > 5 && mine.items.every((item) => item.mine));

  // Finished cases, the one last dealt with first.
  const history = await pages(ada, "history");
  assert.deepEqual(new Set(ids(history.items)), new Set(ids(everything.filter((item) => !item.pending))));
  const times = history.items.map((item) => item.handled_at);
  assert.deepEqual(times, times.toSorted().toReversed());
  // The newest decision, and the answer's own first sign.
  const ownIds = new Set((await db.execute(sql`select a.id ${ours}`)).rows.map(({ id }) => id));
  const own = history.items.filter(({ id }) => ownIds.has(id));
  assert.ok(own.length > 10 && own.every(({ decision }) => decision === "approved"));
  const [{ title, chat }] = (await db.execute(sql`select c.title, c.public_id as chat ${ours} and a.id = ${own[0].id}`)).rows;
  assert.deepEqual([own[0].signs, own[0].chat], [[`Sign ${title}`], chat]);

  // An outside reviewer's pages and totals hold only what they may open.
  const outside = await pages(bola, "mine", true);
  const allowed = await readCases(reviewerCase(bola));
  assert.deepEqual(ids(outside.items), ids(allowed));
  assert.equal(outside.overdue, allowed.filter((item) => item.overdue).length);

  // Page numbers from an old link or a made-up one.
  for (const [asked, shown] of [[0, 1], [-4, 1], [NaN, 1], [2.5, 1], [9_999_999, pending.pages]]) {
    assert.equal((await queuePage(ada, "pending", asked)).page, shown, String(asked));
  }
  assert.deepEqual(await queuePage(run, "mine", 3), { view: "mine", total: 0, overdue: counts.overdue, page: 1, pages: 0, items: [] });
});
