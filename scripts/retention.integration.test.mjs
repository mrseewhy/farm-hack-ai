// Database test: cleanup deletes what is old, all of it, and only that.
//
// Photo storage is replaced, so nothing outside this computer is called.
// Commits rows, deletes them, and refuses any database not on this computer.

import test from "node:test";
import assert from "node:assert/strict";
import { v2 as cloudinary } from "cloudinary";

const url = process.env.DATABASE_URL;
const local = url && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
const skip = process.env.RUN_DB_INTEGRATION !== "1" ? "set RUN_DB_INTEGRATION=1 to run"
  : !local ? "needs a disposable local database" : false;

test("101 old chats, one in use, a photo that will not delete, and an account removal", { skip }, async (t) => {
  const [{ db }, { pool }, { runRetentionCleanup }, photos, { deleteChat }, { removeAccount }, { savePrompt }, { createMessageSchema },
    { getOperationalSnapshot }, { evaluateAlerts }, { sql }] = await Promise.all([
    import("@/lib/data/dal/db"), import("@/lib/auth"), import("@/lib/retention-service"), import("@/lib/data/photo-deletion"),
    import("@/lib/data/delete-chat"), import("@/lib/data/delete-account"), import("@/lib/data/prompt"), import("@/lib/data/validation/chat"),
    import("@/lib/health"), import("@/lib/alerts"), import("drizzle-orm"),
  ]);
  const run = `retention-${process.pid}-${Date.now()}`;
  const mine = sql`user_id like ${run + "%"}`;
  const rows = async (query) => (await db.execute(query)).rows;
  const count = async (query) => (await rows(sql`select count(*)::int as n from ${query}`))[0].n;
  const broken = new Set();
  const destroyed = [];
  t.mock.method(cloudinary.uploader, "destroy", async (id, { type }) => {
    if (broken.has(id)) throw new Error("storage is down");
    if (type === "authenticated") destroyed.push(id);
    return { result: "ok" };
  });
  const quiet = console.error;
  console.error = () => {};
  await db.execute(sql`delete from photo_deletions`);
  await db.execute(sql`delete from retention_runs`);
  t.after(async () => {
    console.error = quiet;
    await db.execute(sql`delete from conversations where ${mine}`);
    await db.execute(sql`delete from assessment_usage where ${mine}`);
    await db.execute(sql`delete from photo_deletions`);
    await db.execute(sql`delete from retention_runs`);
    await db.execute(sql`delete from activity_events where ${mine}`);
    await db.execute(sql`delete from "user" where id like ${run + "%"}`);
    await pool.end();
  });
  const old = sql`now() - interval '400 days'`;
  const chat = async (name, photo) => {
    const [{ id }] = await rows(sql`insert into conversations (user_id, title, created_at, updated_at) values (${run}, ${name}, ${old}, ${old}) returning id`);
    const [{ id: message }] = await rows(sql`insert into messages (conversation_id, role, content, created_at) values (${id}, 'user', 'Spots', ${old}) returning id`);
    if (photo) await db.execute(sql`insert into message_images (message_id, cloudinary_public_id) values (${message}, ${photo})`);
    return { id, message };
  };

  // 1. 101 old chats, more than one batch. Ten have a photo, and storage refuses one of them.
  for (let n = 1; n <= 101; n += 1) await chat(`old ${n}`, n <= 10 ? `${run}/old-${n}` : null);
  broken.add(`${run}/old-3`);
  // Not old: one the farmer is using while cleanup runs, one with a new report of harm, and one from today.
  const busy = await chat("busy", `${run}/busy`);
  const reported = await chat("reported", `${run}/reported`);
  const [{ id: answer }] = await rows(sql`insert into assessments (conversation_id, message_id, structured_result, model, created_at)
    values (${reported.id}, ${reported.message}, '{"uncertainty":{"level":"low"}}', 'test', ${old}) returning id`);
  await db.execute(sql`insert into answer_reports (assessment_id, source, reason) values (${answer}, 'report', 'harmful')`);
  await db.execute(sql`insert into conversations (user_id, title) values (${run}, 'today')`);

  const farmer = await pool.connect();
  await farmer.query("begin");
  await farmer.query("update conversations set updated_at = now() where id = $1", [busy.id]);
  const first = await runRetentionCleanup();
  await farmer.query("commit");
  farmer.release();
  // The chat being used was skipped, not waited for, and is not reported as left behind. The photo is.
  assert.deepEqual([first.status, first.conversationsDeleted, first.imagesDeleted, first.chatsWaiting, first.photosWaiting], ["incomplete", 101, 9, 0, 1]);
  const left = async () => (await rows(sql`select title from conversations where ${mine} order by title`)).map(({ title }) => title);
  assert.deepEqual(await left(), ["busy", "reported", "today"]);
  // The chats that stay keep their photos. The refused file has no record, but is not forgotten.
  assert.equal(await count(sql`message_images i join messages m on m.id = i.message_id join conversations c on c.id = m.conversation_id where c.user_id = ${run}`), 2);
  assert.ok(!destroyed.some((id) => id.endsWith("busy") || id.endsWith("reported")));
  assert.deepEqual(await rows(sql`select public_id as id, attempts from photo_deletions`), [{ id: `${run}/old-3`, attempts: 1 }]);

  // 2. It is tried later, not at once, and staff hear after a day.
  const alerts = async () => evaluateAlerts(await getOperationalSnapshot()).map(({ key }) => key).filter((key) => /photo|cleanup/.test(key));
  assert.deepEqual(await alerts(), []);
  assert.deepEqual(await photos.clearPhotos(), { removed: 0, failed: 0 });
  await db.execute(sql`update photo_deletions set next_try_at = now(), created_at = now() - interval '25 hours'`);
  assert.deepEqual(await photos.clearPhotos(), { removed: 0, failed: 1 });
  assert.deepEqual(await alerts(), ["photos_not_deleted"]);
  const [{ wait }] = await rows(sql`select round(extract(epoch from next_try_at - now()) / 3600)::int as wait from photo_deletions`);
  // One hour after the first refusal, two after the second.
  assert.equal(wait, 2);

  // 3. Storage is back. A second run clears the file and touches nothing else.
  broken.clear();
  await db.execute(sql`update photo_deletions set next_try_at = now()`);
  const second = await runRetentionCleanup();
  assert.deepEqual([second.status, second.conversationsDeleted, second.imagesDeleted, second.chatsWaiting, second.photosWaiting], ["succeeded", 0, 1, 0, 0]);
  assert.deepEqual(await left(), ["busy", "reported", "today"]);
  assert.deepEqual(await alerts(), []);
  assert.deepEqual((await rows(sql`select status, conversations_deleted as n from retention_runs order by id`)), [{ status: "incomplete", n: 101 }, { status: "succeeded", n: 0 }]);

  // 4. Two cleanups at once share the work and delete each file once.
  for (let n = 1; n <= 30; n += 1) await chat(`twice ${n}`, `${run}/twice-${n}`);
  const pair = await Promise.all([runRetentionCleanup(), runRetentionCleanup()]);
  assert.equal(pair[0].conversationsDeleted + pair[1].conversationsDeleted, 30);
  await photos.clearPhotos();
  const twice = destroyed.filter((id) => id.includes("twice"));
  assert.deepEqual([twice.length, new Set(twice).size], [30, 30]);

  // 5. A farmer deletes a chat while storage is down. The chat goes at once, and someone else's request does nothing.
  broken.add(`${run}/reported`);
  await deleteChat("someone-else", reported.id);
  assert.equal((await left()).includes("reported"), true);
  let logged = 0;
  await deleteChat(run, reported.id, async () => { logged += 1; });
  await deleteChat(run, reported.id, async () => { logged += 1; });
  assert.deepEqual([await left(), logged, await count(sql`photo_deletions`)], [["busy", "today"], 1, 1]);
  broken.clear();
  await db.execute(sql`delete from photo_deletions`);

  // 6. The server stops between the upload and the database. The file is found an hour later. One in use never is.
  await photos.expectPhoto(`${run}/lost`);
  await photos.expectPhoto(`${run}/busy`);
  assert.deepEqual(await photos.clearPhotos(), { removed: 0, failed: 0 });
  assert.equal((await photos.photosWaiting()).count, 0);
  await db.execute(sql`update photo_deletions set next_try_at = now()`);
  assert.deepEqual(await photos.clearPhotos(), { removed: 1, failed: 0 });
  assert.ok(destroyed.includes(`${run}/lost`) && !destroyed.includes(`${run}/busy`));
  await photos.keepPhoto(`${run}/busy`);

  // 7. An account is removed while its farmer sends a question. Nothing is left behind.
  const person = `${run}-leaver`;
  await db.execute(sql`insert into "user" (id, name, email, "emailVerified", role, banned, "createdAt", "updatedAt")
    values (${person}, 'Ada', ${person + "@e2e.test"}, true, 'farmer', false, now(), now())`);
  let release;
  const held = new Promise((done) => { release = done; });
  let saved;
  const started = new Promise((done) => { saved = done; });
  const asking = db.transaction(async (tx) => {
    const { message } = await savePrompt(tx, person, createMessageSchema.parse({ conversationId: null, role: "user", content: "Last question" }));
    await tx.execute(sql`insert into message_images (message_id, cloudinary_public_id) values (${message.id}, ${run + "/leaver"})`);
    saved();
    await held;
  });
  await started;
  const removing = db.transaction((tx) => removeAccount(tx, person));
  await new Promise((done) => setTimeout(done, 150));
  release();
  await Promise.all([asking, removing]);
  assert.equal(await count(sql`conversations where user_id = ${person}`), 0);
  assert.equal(await count(sql`assessment_jobs where user_id = ${person}`), 0);
  assert.equal(await count(sql`"user" where id = ${person}`), 0);
  assert.deepEqual(await photos.clearPhotos(), { removed: 1, failed: 0 });
  assert.ok(destroyed.includes(`${run}/leaver`));

  // 8. A run that stops half way is reported the next time anyone looks.
  await db.execute(sql`insert into retention_runs (status, created_at) values ('running', now() - interval '2 hours')`);
  assert.deepEqual(await alerts(), ["cleanup_failed"]);
});
