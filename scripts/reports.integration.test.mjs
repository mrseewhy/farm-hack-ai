// Database test: growers' concerns reach staff and stay with the right answer.
//
// It commits rows, deletes them, and refuses any database not on this computer.

import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.DATABASE_URL;
const local = url && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
const skip = process.env.RUN_DB_INTEGRATION !== "1" ? "set RUN_DB_INTEGRATION=1 to run"
  : !local ? "needs a disposable local database" : false;

test("a concern is saved once, by its owner, and reopens the case for staff", { skip }, async (t) => {
  const [{ db }, { pool }, { saveReport }, { loadConversation }, { withdrawn }, { readCases }, { reportSchema }, { sql }] =
    await Promise.all([
      import("@/lib/data/dal/db"), import("@/lib/auth"), import("@/lib/data/answer-reports"),
      import("@/lib/data/load-conversation"), import("@/lib/review-policy"), import("@/lib/data/review-cases"),
      import("@/lib/data/validation/report"), import("drizzle-orm"),
    ]);
  const owner = `guest:report-test-${process.pid}-${Date.now()}`;
  const one = async (query) => (await db.execute(query)).rows[0];
  t.after(async () => {
    await db.execute(sql`delete from conversations where user_id = ${owner}`);
    await pool.end();
  });

  const { id: chat } = await one(sql`insert into conversations (user_id, title, language) values (${owner}, 'T', 'English') returning id`);
  const say = async (role) => (await one(sql`insert into messages (conversation_id, role, content, language)
    values (${chat}, ${role}, 'Text', 'English') returning id`)).id;
  const question = await say("user");
  const reply = await say("assistant");
  // An id that is never picked for the low-uncertainty sample.
  const { id: answer } = await one(sql`insert into assessments (id, conversation_id, message_id, assistant_message_id, structured_result, model)
    values (900000001, ${chat}, ${question}, ${reply}, ${JSON.stringify({ uncertainty: { level: "low", reason: "Clear" } })}, 'm') returning id`);

  const report = (who, messageId, source) => db.transaction((tx) =>
    saveReport(tx, who, { ...reportSchema.parse({ messageId: randomUUID(), reason: null, details: "" }), messageId }, source));
  const state = async () => ({
    pending: (await readCases(sql`c.id = ${answer}`))[0]?.pending ?? false,
    ...(await one(sql`select ${withdrawn} withdrawn from assessments where id = ${answer}`)),
  });
  const newest = async () => (await one(sql`select coalesce(max(id), 0)::int id from answer_reports where assessment_id = ${answer}`)).id;
  const decide = (decision, seen) => db.execute(sql`insert into safety_reviews (assessment_id, admin_id, decision, notes, seen_report_id)
    values (${answer}, 'staff', ${decision}, 'Test', ${seen})`);
  const shown = async () => (await loadConversation(owner, chat)).messages.map((message) => message.reported);

  // Low uncertainty alone does not need staff.
  assert.deepEqual(await state(), { pending: false, withdrawn: false });
  assert.deepEqual(await shown(), [null, false]);

  // Someone else's answer, a question and a missing answer all look the same.
  assert.equal(await report("guest:someone-else", reply), null);
  assert.equal(await report(owner, question), null);
  assert.equal(await report(owner, 2_147_483_647), null);
  assert.equal(await newest(), 0);

  // Five taps at once save one report.
  const taps = await Promise.all(Array.from({ length: 5 }, () => report(owner, reply)));
  assert.equal(taps.filter((tap) => tap.created).length, 1);
  assert.equal((await one(sql`select count(*)::int n from answer_reports where assessment_id = ${answer}`)).n, 1);
  assert.deepEqual(await state(), { pending: true, withdrawn: false });
  assert.deepEqual(await shown(), [null, true]);

  // A decision made before staff saw the report does not close it.
  const first = await newest();
  await decide("approved", 0);
  assert.equal((await state()).pending, true);
  await decide("approved", first);
  assert.deepEqual(await state(), { pending: false, withdrawn: false });
  // Withdrawn advice waits until staff finish following up.
  await decide("unsafe", first);
  assert.deepEqual(await state(), { pending: true, withdrawn: true });

  // Negative feedback on withdrawn advice does not restore it.
  assert.equal((await report(owner, reply, "feedback")).created, true);
  assert.deepEqual(await state(), { pending: true, withdrawn: true });
  const { messages } = await loadConversation(owner, chat);
  assert.notEqual(messages[1].content, "Text");
  assert.equal(messages[1].reported, true);
  await decide("approved", await newest());
  assert.deepEqual(await state(), { pending: false, withdrawn: false });
});
