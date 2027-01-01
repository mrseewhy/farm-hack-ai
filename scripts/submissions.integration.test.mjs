// Database test: one press of Send is one question, however often it arrives.
//
// Commits rows, deletes them, and refuses any database not on this computer.

import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.DATABASE_URL;
const local = url && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
const skip = process.env.RUN_DB_INTEGRATION !== "1" ? "set RUN_DB_INTEGRATION=1 to run"
  : !local ? "needs a disposable local database" : false;

test("a repeated send finds its question, and a promised photo holds it back", { skip }, async (t) => {
  const [{ db }, { pool }, p, { executeAssessment }, { createMessageSchema }, { sql }] = await Promise.all([
    import("@/lib/data/dal/db"), import("@/lib/auth"), import("@/lib/data/prompt"), import("@/lib/assessment-service"),
    import("@/lib/data/validation/chat"), import("drizzle-orm"),
  ]);
  const run = `guest:submissions-${process.pid}-${Date.now()}`;
  const [ada, bola] = [`${run}-ada`, `${run}-bola`];
  t.after(async () => {
    await db.execute(sql`delete from conversations where user_id like ${run + "%"}`);
    await db.execute(sql`delete from assessment_usage where user_id like ${run + "%"}`);
    await pool.end();
  });
  const save = (owner, extra) => db.transaction((tx) => p.savePrompt(tx, owner,
    createMessageSchema.parse({ conversationId: null, role: "user", content: "Yellow leaves", ...extra })));
  const count = async (owner) => (await db.execute(sql`select
    (select count(*)::int from messages m join conversations c on c.id = m.conversation_id where c.user_id = ${owner}) questions,
    (select count(*)::int from conversations where user_id = ${owner}) chats,
    (select count(*)::int from assessment_usage where user_id = ${owner}) charged,
    (select count(*)::int from assessment_jobs where user_id = ${owner}) queued`)).rows[0];

  // Five copies arrive together. One is saved, charged and queued.
  const submissionId = randomUUID();
  const copies = await Promise.all(Array.from({ length: 5 }, () => save(ada, { submissionId })));
  assert.equal(new Set(copies.map(({ message }) => message.id)).size, 1);
  assert.equal(copies.filter(({ repeated }) => !repeated).length, 1);
  assert.deepEqual(await count(ada), { questions: 1, chats: 1, charged: 1, queued: 1 });

  // Someone else cannot use the ID to read or join that question.
  await assert.rejects(save(bola, { submissionId }));
  assert.deepEqual(await count(bola), { questions: 0, chats: 0, charged: 0, queued: 0 });

  // At the daily limit, a repeat is still found. Only a new question is refused.
  await db.execute(sql`insert into assessment_usage (user_id, message_id) select ${ada}, -nextval('messages_id_seq') from generate_series(1, 100)`);
  assert.equal((await save(ada, { submissionId })).repeated, true);
  await assert.rejects(save(ada, { submissionId: randomUUID() }), /limited/);

  // A promised photo: not queued, and never answered without it.
  const held = await save(bola, { submissionId: randomUUID(), awaitingPhoto: true });
  const ids = [held.conversation.id, held.message.id];
  assert.deepEqual(await count(bola), { questions: 1, chats: 1, charged: 1, queued: 0 });
  await assert.rejects(executeAssessment({ userId: bola, conversationId: ids[0], messageId: ids[1], language: "English" }), /photo/);
  // Only its owner can decide.
  assert.equal(await db.transaction((tx) => p.continueWithoutPhoto(tx, ada, ...ids)), false);
  await assert.rejects(db.transaction((tx) => p.removeUnsent(tx, ada, ...ids)));
  // Both choices at once. Exactly one wins.
  // Both used to wait on each other, so try it many times.
  let [kept, undone] = [];
  for (let round = 0; round < 25; round += 1) {
    const again = await save(bola, { submissionId: randomUUID(), awaitingPhoto: true });
    const target = [again.conversation.id, again.message.id];
    const acts = [(tx) => p.continueWithoutPhoto(tx, bola, ...target), (tx) => p.removeUnsent(tx, bola, ...target).catch((error) => {
      // The chat may already be gone. Any database error is a failure.
      assert.match(error.message, /Access denied/);
      return { success: false };
    })];
    const [one, two] = await Promise.all((round % 2 ? acts : acts.reverse()).map((act) => db.transaction(act)));
    [kept, undone] = round % 2 ? [one, two] : [two, one];
    assert.notEqual(kept, undone.success);
    await db.execute(sql`delete from conversations where id = ${target[0]}`);
    await db.execute(sql`delete from assessment_usage where message_id = ${target[1]}`);
  }
  kept = await db.transaction((tx) => p.continueWithoutPhoto(tx, bola, ...ids));
  assert.deepEqual(await count(bola), kept ? { questions: 1, chats: 1, charged: 1, queued: 1 } : { questions: 0, chats: 0, charged: 0, queued: 0 });

  // With no words there is nothing to ask without the photo.
  const silent = await save(bola, { content: "", awaitingPhoto: true });
  assert.equal(await db.transaction((tx) => p.continueWithoutPhoto(tx, bola, silent.conversation.id, silent.message.id)), false);
  assert.equal((await db.transaction((tx) => p.removeUnsent(tx, bola, silent.conversation.id, silent.message.id))).success, true);
});
