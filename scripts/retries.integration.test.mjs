// Database simulation: 11 guest questions fail just after a worker run.
//
// Uses the real save, answer and worker code with Gemini's network call
// replaced. Time passes by moving the rows into the past. Commits rows, deletes
// them, and refuses any database not on this computer.

import test from "node:test";
import assert from "node:assert/strict";

const url = process.env.DATABASE_URL;
const local = url && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
const skip = process.env.RUN_DB_INTEGRATION !== "1" ? "set RUN_DB_INTEGRATION=1 to run"
  : !local ? "needs a disposable local database" : false;

test("11 failed guest questions are answered before their chats close", { skip }, async (t) => {
  delete process.env.E2E_MODE;
  process.env.REQUIRE_EXPERT_GUIDANCE = "0";
  process.env.GEMINI_API_KEY = "test-key";
  process.env.CRON_SECRET = "test";
  const [{ db }, { pool }, { savePrompt }, { executeAssessment, processAssessmentJobs, retryNow }, { createMessageSchema },
    { retryStatus }, { RETRY_BATCH, RETRY_LANES, GUEST_ACCESS_HOURS, nextTryBy }, pause, { sql }] = await Promise.all([
    import("@/lib/data/dal/db"), import("@/lib/auth"), import("@/lib/data/prompt"), import("@/lib/assessment-service"),
    import("@/lib/data/validation/chat"), import("@/lib/data/retry-status"), import("@/lib/jobs"),
    import("@/lib/data/answer-pause"), import("drizzle-orm"),
  ]);
  const run = `guest:retry-${process.pid}-${Date.now()}`;
  const mine = sql`user_id like ${run + "%"}`;
  const realFetch = globalThis.fetch;
  let [down, calls, busy, most] = [true, 0, 0, 0];
  globalThis.fetch = async () => {
    calls += 1;
    most = Math.max(most, busy += 1);
    await new Promise((done) => setTimeout(done, 20));
    busy -= 1;
    if (down) return new Response("{}", { status: 503 });
    return Response.json({ candidates: [{ finishReason: "STOP", content: { role: "model", parts: [{ text: JSON.stringify({
      observedSigns: ["Yellow leaves"], possibleCauses: ["Possible water stress"], followUpQuestions: ["When did it start?"],
      immediateActions: ["Check the soil"], whenToSeekHelp: "Consult an agricultural extension worker if it spreads.",
      uncertainty: { level: "medium", reason: "No photo." },
    }) }] } }] });
  };
  const wipe = async () => {
    await db.execute(sql`delete from conversations where ${mine}`);
    await db.execute(sql`delete from assessment_usage where ${mine}`);
  };
  t.after(async () => {
    globalThis.fetch = realFetch;
    await db.execute(sql`delete from answer_pauses where paused_by = ${run}`);
    await db.execute(sql`delete from admin_audit_events where admin_id = ${run}`);
    await wipe();
    await pool.end();
  });
  const quiet = console.error;
  console.error = () => {};
  t.after(() => { console.error = quiet; });

  let people = 0;
  const ask = async () => {
    const userId = `${run}-${++people}`;
    const input = createMessageSchema.parse({ conversationId: null, role: "user", content: "yellow leaves", crop: "maize" });
    const saved = await db.transaction((tx) => savePrompt(tx, userId, input));
    const question = { userId, conversationId: saved.conversation.id, messageId: saved.message.id, language: "English" };
    assert.equal((await executeAssessment(question)).queued, true);
    return question;
  };
  const pass = async (hours) => {
    const ago = sql`make_interval(secs => ${hours * 3600})`;
    await db.execute(sql`update conversations set created_at = created_at - ${ago} where ${mine}`);
    await db.execute(sql`update assessment_jobs set available_at = available_at - ${ago} where ${mine}`);
    await db.execute(sql`update assessment_usage set attempted_at = attempted_at - ${ago} where ${mine}`);
  };
  const jobs = async () => (await db.execute(sql`select j.status, j.attempts, j.last_error, j.conversation_id as chat,
    exists (select 1 from assessments a where a.message_id = j.message_id) as answered
    from assessment_jobs j where ${mine} order by j.id`)).rows;
  const eleven = async () => { const list = []; while (list.length < 11) list.push(await ask()); return list; };

  // 1. The AI is back by the next run. Ten are answered, then the eleventh an hour later.
  const burst = await eleven();
  const now = new Date();
  const shown = await Promise.all(burst.map(async ({ conversationId, messageId }) => (await retryStatus(conversationId, now)).get(messageId)));
  assert.equal(shown[9].nextTryAt.getTime(), nextTryBy(now, now, 0).getTime());
  assert.equal(shown[10].nextTryAt - shown[9].nextTryAt, 3_600_000);
  down = false;
  await pass(1.99);
  assert.deepEqual(await processAssessmentJobs(RETRY_BATCH), { processed: 10, succeeded: 10, retried: 0, dead: 0 });
  assert.equal(most, RETRY_LANES);
  await pass(1);
  assert.equal((await processAssessmentJobs(RETRY_BATCH)).succeeded, 1);
  assert.ok((await jobs()).every((job) => job.answered && job.attempts === 1));
  await wipe();

  // 2. The AI is down for 12 hours. Nobody runs out of attempts, and all 11 are answered in time.
  down = true;
  await eleven();
  let clock = 0;
  for (let hour = 1; hour < GUEST_ACCESS_HOURS; hour += 1) {
    // Hosts pick any minute in the hour. Alternate the shortest and longest gaps.
    const at = hour + (hour % 2 ? 0 : 0.95);
    await pass(at - clock);
    clock = at;
    down = at < 12;
    await processAssessmentJobs(RETRY_BATCH);
  }
  assert.ok((await jobs()).every((job) => job.answered && job.attempts <= 5), JSON.stringify(await jobs()));
  await wipe();

  // 3. It never comes back. Each question stops after five attempts.
  down = true;
  await eleven();
  for (let hour = 0; hour < GUEST_ACCESS_HOURS - 1; hour += 1) { await pass(1); await processAssessmentJobs(RETRY_BATCH); }
  assert.ok((await jobs()).every((job) => job.status === "dead" && job.attempts === 5), JSON.stringify(await jobs()));
  await wipe();

  // 4. After the chat closes, nobody can read an answer, so none is paid for.
  const late = await ask();
  await pass(GUEST_ACCESS_HOURS);
  const before = calls;
  assert.equal((await processAssessmentJobs(RETRY_BATCH)).processed, 0);
  assert.deepEqual((await jobs()).map(({ status, last_error }) => [status, last_error]), [["dead", "Guest access ended"]]);
  assert.equal(await retryNow(late.conversationId), "busy");
  assert.equal(calls, before);
  await wipe();

  // 5. A guest presses Retry repeatedly, and while the worker runs. One answer, no extra attempts.
  const mineNow = await ask();
  assert.equal(await retryNow(mineNow.conversationId), "busy"); // Within 15 seconds of the first try.
  assert.equal((await jobs())[0].attempts, 0);
  for (const left of [1, 2, 3]) {
    await pass(0.01);
    assert.equal(await retryNow(mineNow.conversationId), "retried");
    assert.equal((await jobs())[0].attempts, left);
  }
  await pass(0.01);
  assert.equal(await retryNow(mineNow.conversationId), "busy");
  assert.equal((await retryStatus(mineNow.conversationId)).get(mineNow.messageId).canTryNow, false);
  await db.execute(sql`update assessment_jobs set attempts = 1, available_at = now() - interval '1 minute' where ${mine}`);
  down = false;
  const start = calls;
  await Promise.all([retryNow(mineNow.conversationId), processAssessmentJobs(RETRY_BATCH), retryNow(mineNow.conversationId)]);
  assert.equal(calls - start, 1);
  assert.deepEqual((await jobs()).map(({ status, attempts, answered }) => [status, attempts, answered]), [["succeeded", 2, true]]);
  await wipe();

  // 6. No time is shown when nothing will run.
  down = true;
  const quietly = await ask();
  const time = async () => (await retryStatus(quietly.conversationId)).get(quietly.messageId);
  assert.ok((await time()).nextTryAt);
  delete process.env.CRON_SECRET;
  assert.deepEqual(await time(), { nextTryAt: null, canTryNow: true });
  process.env.CRON_SECRET = "test";
  await db.transaction((tx) => pause.pauseAnswers(tx, run, "Rehearsal"));
  assert.deepEqual(await time(), { nextTryAt: null, canTryNow: false });
});
