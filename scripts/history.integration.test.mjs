// Database test: every chat can be reached, and every visible change is noticed.
//
// Commits rows, deletes them, and refuses any database not on this computer.

import test from "node:test";
import assert from "node:assert/strict";

const url = process.env.DATABASE_URL;
const local = url && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
const skip = process.env.RUN_DB_INTEGRATION !== "1" ? "set RUN_DB_INTEGRATION=1 to run"
  : !local ? "needs a disposable local database" : false;

test("chat pages and the change check", { skip }, async (t) => {
  const [{ db }, { pool }, h, { loadConversation }, { sql }] = await Promise.all([
    import("@/lib/data/dal/db"), import("@/lib/auth"), import("@/lib/data/chat-history"), import("@/lib/data/load-conversation"), import("drizzle-orm"),
  ]);
  const run = `history-${process.pid}-${Date.now()}`;
  const one = async (query) => (await db.execute(query)).rows[0];
  t.after(async () => {
    await db.execute(sql`delete from answer_pauses where paused_by = ${run}`);
    await db.execute(sql`delete from conversations where user_id like ${run + "%"}`);
    await db.execute(sql`delete from assessment_usage where user_id like ${run + "%"}`);
    await pool.end();
  });

  // 95 chats, many changed in the same microsecond, so the time alone cannot order them.
  await db.execute(sql`insert into conversations (user_id, title, updated_at)
    select ${run}, 'Chat ' || n, timestamp '2026-12-01 08:00:00.123456' + make_interval(hours => n / 10) from generate_series(1, 95) n`);
  await db.execute(sql`insert into conversations (user_id, title) values (${run + "-other"}, 'Not theirs')`);
  const seen = [];
  const sizes = [];
  let next = null;
  do {
    const page = await h.chatHistory(run, next);
    seen.push(...page.chats.map(({ id }) => id));
    sizes.push(page.chats.length);
    next = page.next;
  } while (next);
  assert.deepEqual(sizes, [30, 30, 30, 5]);
  const expected = (await db.execute(sql`select public_id as id from conversations where user_id = ${run} order by updated_at desc, public_id desc`)).rows.map(({ id }) => id);
  assert.deepEqual(seen, expected);
  for (const bad of ["", "x", "1|2", "2026-12-01 08:00:00|1", "2026-12-01 08:00:00|1; drop table x", "2026-12-01 08:00:00|" + "-".repeat(36)]) assert.equal(await h.chatHistory(run, bad), null, bad);

  // With many farmers, a page is read from the index and not by sorting.
  await db.execute(sql`insert into conversations (user_id, title, updated_at)
    select ${run + "-crowd"} || (n % 50), 'Chat', now() - make_interval(mins => n) from generate_series(1, 20000) n`);
  await db.execute(sql`analyze conversations`);
  const plan = (await db.execute(sql`explain select id, title, updated_at::text as at from conversations where user_id = ${run + "-crowd7"} order by updated_at desc, public_id desc limit 31`))
    .rows.map((row) => row["QUERY PLAN"]).join("\n");
  assert.match(plan, /conversations_history_idx/);
  assert.doesNotMatch(plan, /Sort/);

  // Everything a farmer would see changes the version. Looking does not.
  const link = seen[0];
  const { id: chat } = await one(sql`select id from conversations where public_id = ${link}`);
  const version = () => h.chatVersion(run, chat);
  let last = await version();
  const changes = async (label, query) => {
    const result = query ? (await db.execute(query)).rows[0] : undefined;
    const now = await version();
    assert.notEqual(now, last, label);
    assert.equal(now, await version(), `${label} settles`);
    last = now;
    return result;
  };
  const { id: question } = await changes("question", sql`insert into messages (conversation_id, role, content, awaiting_photo) values (${chat}, 'user', 'Spots', true) returning id`);
  await changes("photo late", sql`update messages set created_at = created_at - interval '3 minutes' where id = ${question}`);
  await changes("photo", sql`insert into message_images (message_id, cloudinary_public_id) values (${question}, 'f/x')`);
  await changes("photo done", sql`update messages set awaiting_photo = false where id = ${question}`);
  await changes("queued", sql`insert into assessment_jobs (conversation_id, message_id, user_id) values (${chat}, ${question}, ${run})`);
  await changes("running", sql`insert into assessment_usage (message_id, user_id, lease_until) values (${question}, ${run}, now() + interval '1 minute')`);
  await changes("lease over", sql`update assessment_usage set lease_until = null where message_id = ${question}`);
  await changes("retry later", sql`update assessment_jobs set attempts = 1, available_at = now() + interval '2 hours' where message_id = ${question}`);
  const { id: reply } = await changes("reply", sql`insert into messages (conversation_id, role, content) values (${chat}, 'assistant', 'Advice') returning id`);
  const { id: answer } = await changes("answer", sql`insert into assessments (conversation_id, message_id, assistant_message_id, structured_result, model)
    values (${chat}, ${question}, ${reply}, '{"uncertainty":{"level":"low"}}', 'test') returning id`);
  await changes("done", sql`update assessment_jobs set status = 'succeeded' where message_id = ${question}`);
  await changes("report", sql`insert into answer_reports (assessment_id, source, reason) values (${answer}, 'report', 'harmful')`);
  const { id: review } = await changes("withdrawal and correction", sql`insert into safety_reviews (assessment_id, admin_id, decision, notes, correction) values (${answer}, 'x', 'unsafe', 'n', 'Use water only') returning id`);
  assert.equal((await loadConversation(run, chat)).version, last);
  await changes("read", sql`update safety_reviews set acknowledged_at = now() where id = ${review}`);
  await changes("contact", sql`insert into contact_permissions (assessment_id, method, contact) values (${answer}, 'call', '080')`);
  await changes("contact ended", sql`update contact_permissions set contact = null, ended_at = now() where assessment_id = ${answer}`);
  await changes("restored", sql`insert into safety_reviews (assessment_id, admin_id, decision, notes) values (${answer}, 'x', 'approved', 'n')`);
  await changes("feedback", sql`insert into follow_ups (conversation_id, message_id, farmer_observation, outcome) values (${chat}, ${reply}, 'Better', 'helped')`);
  await changes("pause", sql`insert into answer_pauses (reason, paused_by) values ('Test pause', ${run})`);
  await changes("resume", sql`update answer_pauses set resumed_at = now(), resumed_by = 'x', resume_note = 'ok' where paused_by = ${run}`);
  assert.equal(await h.chatVersion(run + "-other", chat), null);
  // A reminder asks how the crop did after an older answer, whether or not it was useful, and never for withdrawn advice.
  const { public_id: messageId } = await one(sql`select public_id from messages where id = ${reply}`);
  assert.deepEqual(await h.followUpReminder(run, new Date(Date.now() + 60_000)), { conversationId: link, messageId });
  assert.equal(await h.followUpReminder(run, new Date(Date.now() - 60_000)), null);
  await changes("how the crop did", sql`insert into crop_checks (assessment_id, action, change, visit) values (${answer}, 'none', 'unknown', 'no')`);
  assert.equal(await h.followUpReminder(run, new Date(Date.now() + 60_000)), null);
  assert.ok(await one(sql`select 1`));
});
