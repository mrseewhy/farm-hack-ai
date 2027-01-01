// Database rehearsal of one invented incident, from a guest's report to closure.
//
// A low-uncertainty answer told a guest to rub kerosene on the leaves. Every
// name, number and message here is made up. It commits rows, deletes them, and
// refuses any database not on this computer.

import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.DATABASE_URL;
const local = url && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
const skip = process.env.RUN_DB_INTEGRATION !== "1" ? "set RUN_DB_INTEGRATION=1 to run"
  : !local ? "needs a disposable local database" : false;

test("an incident is followed from a guest report to closure", { skip }, async (t) => {
  const [{ db }, { pool }, { assignCase, countCases, readCases }, { saveReview }, { saveReport }, { loadConversation },
    { givePermission, saveCaseUpdate, saveReceipt, stopPermission }, { caseUpdateSchema, permissionSchema }, { sql }] = await Promise.all([
    import("@/lib/data/dal/db"), import("@/lib/auth"), import("@/lib/data/review-cases"), import("@/lib/data/safety-reviews"),
    import("@/lib/data/answer-reports"), import("@/lib/data/load-conversation"), import("@/lib/data/case-updates"),
    import("@/lib/data/validation/case"), import("drizzle-orm"),
  ]);
  const run = `incident-${process.pid}-${Date.now()}`;
  const guest = `guest:${run}`;
  const [ada, bola] = [`${run}-ada`, `${run}-bola`];
  const one = async (query) => (await db.execute(query)).rows[0];
  const write = (work) => db.transaction(work);
  t.after(async () => {
    await db.execute(sql`delete from conversations where user_id = ${guest}`);
    await db.execute(sql`delete from admin_audit_events where admin_id like ${run + "%"}`);
    await db.execute(sql`delete from "user" where id like ${run + "%"}`);
    await pool.end();
  });
  for (const id of [ada, bola]) {
    await db.execute(sql`insert into "user" (id, name, email, "emailVerified", role, banned, "createdAt", "updatedAt")
      values (${id}, ${id}, ${id + "@e2e.test"}, true, 'manager', false, now(), now())`);
  }

  const { id: chat } = await one(sql`insert into conversations (user_id, title, language) values (${guest}, 'T', 'English') returning id`);
  const message = async (role, text) => (await one(sql`insert into messages (conversation_id, role, content, language)
    values (${chat}, ${role}, ${text}, 'English') returning id`)).id;
  const question = await message("user", "small insects under my pepper leaves");
  const reply = await message("assistant", "Rub kerosene on the leaves");
  // An odd id, so the low-uncertainty sample cannot be why it is in the queue.
  const { id } = await one(sql`insert into assessments (id, conversation_id, message_id, assistant_message_id, structured_result, model)
    values (920000001, ${chat}, ${question}, ${reply}, ${JSON.stringify({ observedSigns: ["Insects"], possibleCauses: ["Pests"],
      followUpQuestions: [], immediateActions: ["Rub kerosene on the leaves"], whenToSeekHelp: "Ask.",
      uncertainty: { level: "low", reason: "Clear." } })}, 'm') returning id`);

  const found = async () => (await readCases(sql`c.id = ${id}`))[0];
  const hours = async () => Math.round((await found()).due_in / 60);
  const lagos = async (days) => (await one(sql`select ((now() at time zone 'Africa/Lagos')::date + ${days}::int)::text d`)).d;
  const newest = (table) => one(sql`select coalesce(max(id), 0)::int n from ${sql.raw(table)} where assessment_id = ${id}`).then(({ n }) => n);
  const number = () => one(sql`select contact, ended_at from contact_permissions where assessment_id = ${id}`);
  const decide = async (decision, correction = "") => write(async (tx) => saveReview(tx, ada, {
    assessmentId: id, decision, notes: "PRIVATE", correction, seenReviewId: await newest("safety_reviews"), seenReportId: await newest("answer_reports") }));
  const follow = async (input, actor = ada) => {
    const parsed = caseUpdateSchema.parse({ assessmentId: id, contact: "none", visit: "undecided", close: false, note: "PRIVATE NOTE",
      nextCheck: input.close ? null : await lagos(1), seenUpdateId: await newest("case_updates"), seenReviewId: await newest("safety_reviews"),
      seenPermission: true, ...input });
    return write((tx) => saveCaseUpdate(tx, actor, parsed));
  };
  const agree = (owner, contact = "0800 000 1234") => write((tx) =>
    givePermission(tx, owner, { ...permissionSchema.parse({ messageId: randomUUID(), method: "call", contact }), messageId: reply }));
  const start = await countCases();

  // A quiet answer needs nobody, and cannot collect a phone number.
  assert.equal(await found(), undefined);
  assert.equal(await agree(guest), null);

  // 1. The guest reports harm.
  await write((tx) => saveReport(tx, guest, { messageId: reply, reason: "harmful", details: "The leaves burned" }));
  assert.deepEqual([(await found()).priority, (await found()).reasons, await hours()], [0, ["harmful"], 24]);
  assert.match(await follow({ visit: "not_needed", close: true }), /decision about the advice/);

  // 2. Staff withdraw and correct it. The case stays open until it is followed up.
  assert.equal(await decide("unsafe", "Rinse the leaves with clean water. Do not use kerosene."), null);
  assert.deepEqual([(await found()).pending, (await found()).reasons], [true, ["undelivered"]]);
  assert.equal((await countCases()).pending, start.pending + 1);

  // 3. The guest opens the chat. Opening is not confirming, and only the owner counts.
  const seen = async () => (await loadConversation(guest, chat)).messages.at(-1);
  const receipt = async (owner, read, reviewId) => write((tx) => saveReceipt(tx, owner, { messageId: reply, reviewId, read }));
  const first = (await seen()).noticePublicId;
  assert.match((await seen()).correction, /clean water/);
  assert.equal(await receipt("guest:someone-else", true, first), false);
  assert.equal(await receipt(guest, false, first), true);
  assert.deepEqual([(await seen()).noticeRead, (await found()).reasons], [false, ["undelivered"]]);

  // 4. Nobody may contact them before they agree, and strangers cannot agree for them.
  assert.match(await follow({ contact: "failed" }), /not agreed/);
  assert.equal(await agree("guest:someone-else"), null);
  assert.throws(() => permissionSchema.parse({ messageId: randomUUID(), method: "call", contact: "call me" }));
  assert.ok(await agree(guest));
  assert.equal((await number()).contact, "08000001234");
  // The chat gets only the last digits, and nothing staff wrote.
  assert.deepEqual((await seen()).permission, { method: "call", ending: "1234" });
  assert.doesNotMatch(JSON.stringify(await seen()), /08000001234|PRIVATE/);

  // 5. Two people log an attempt from the same page. One is told.
  const page = { seenUpdateId: 0, contact: "failed", nextCheck: await lagos(2) };
  const race = await Promise.all([follow(page, ada), follow(page, bola)]);
  assert.equal(race.filter((error) => error === null).length, 1);
  assert.match(race.find((error) => error !== null), /changed while the page was open/);

  // A failed contact keeps an owner, and is due at the end of the chosen day.
  const owner = [ada, bola][race.indexOf(null)];
  const held = await found();
  assert.deepEqual([held.pending, held.assignee, held.overdue], [true, owner, false]);
  assert.ok(held.due_in > 47 * 60 && held.due_in <= 72 * 60, String(held.due_in));
  assert.match(await write((tx) => assignCase(tx, ada, id, { assignee: null, backup: null }, { assignee: owner, backup: null })), /must keep this case/);
  assert.equal(await write((tx) => assignCase(tx, ada, id, { assignee: bola, backup: ada }, { assignee: owner, backup: null })), null);
  assert.match(await follow({ visit: "not_needed", close: true }), /3 failed attempts/);
  assert.match(await follow({ nextCheck: await lagos(31) }), /up to 30 days/);
  assert.match(await follow({ nextCheck: await lagos(-1) }), /from today/);
  assert.match(await follow({ nextCheck: null }), /when to check/);

  // A missed check becomes overdue and reaches the alert.
  await db.execute(sql`update case_updates set next_check = next_check - 5 where assessment_id = ${id}`);
  assert.deepEqual([(await found()).overdue, (await countCases()).urgentOverdue], [true, start.urgentOverdue + 1]);

  // 6. The next call gets through, and a visit is planned. It cannot close yet.
  assert.equal(await follow({ contact: "reached", visit: "planned" }, bola), null);
  assert.deepEqual([(await found()).reasons, (await found()).priority, (await found()).overdue], [["follow_up"], 1, false]);
  assert.match(await follow({ visit: "planned", close: true }), /visit/);

  // 7. A newer correction needs confirming again. An old receipt does not count.
  assert.equal(await decide("unsafe", "Rinse twice with clean water."), null);
  assert.deepEqual([(await found()).reasons, await hours()], [["undelivered"], 24]);
  assert.equal(await receipt(guest, true, first), false);
  assert.equal(await receipt(guest, true, (await seen()).noticePublicId), true);
  assert.deepEqual([(await seen()).noticeRead, (await found()).reasons], [true, ["follow_up"]]);

  // 8. The visit is done. Closing deletes the number and empties the queue.
  assert.match(await follow({ visit: "done", close: true, seenPermission: false }), /changed while/);
  assert.equal(await follow({ visit: "done", close: true }), null);
  assert.equal((await found()).pending, false);
  assert.deepEqual([(await number()).contact, (await number()).ended_at !== null], [null, true]);
  assert.equal((await countCases()).pending, start.pending);
  assert.match((await seen()).correction, /Rinse twice/);

  // A new number reopens it. Three failures may close it. Stopping deletes at once.
  assert.ok(await agree(guest, "+234 800 000 5678"));
  assert.deepEqual([(await found()).pending, (await found()).reasons], [true, ["follow_up"]]);
  assert.ok(await write((tx) => stopPermission(tx, guest, reply)));
  assert.deepEqual([(await number()).contact, (await found()).pending], [null, false]);
  assert.equal(await decide("unsafe", "Final."), null);
  assert.ok(await agree(guest));
  for (let attempt = 0; attempt < 2; attempt++) assert.equal(await follow({ contact: "failed" }), null);
  assert.equal(await follow({ contact: "failed", visit: "not_needed", close: true }), null);
  assert.equal((await found()).pending, false);

  // Deleting the chat takes the case with it. The audit log holds no private text.
  const { log } = await one(sql`select string_agg(metadata, '') log from admin_audit_events
    where admin_id in (${ada}, ${bola}) and action = 'update_case'`);
  assert.match(log, /"closed":true/);
  assert.doesNotMatch(log, /PRIVATE|0800|5678|1234/);
  await db.execute(sql`delete from conversations where id = ${chat}`);
  assert.equal(await newest("case_updates"), 0);
  assert.equal(await number(), undefined);
});
