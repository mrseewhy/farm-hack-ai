// Database test: one question has one limit, one answer and a full cost record.
//
// Uses the real answer, retry and worker code with Gemini's network call
// replaced. Commits rows, deletes them, and refuses any database not on this
// computer.

import test from "node:test";
import assert from "node:assert/strict";

const url = process.env.DATABASE_URL;
const local = url && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
const skip = process.env.RUN_DB_INTEGRATION !== "1" ? "set RUN_DB_INTEGRATION=1 to run"
  : !local ? "needs a disposable local database" : false;

test("every retry shares one limit, and every paid call is recorded", { skip }, async (t) => {
  delete process.env.E2E_MODE;
  process.env.REQUIRE_EXPERT_GUIDANCE = "0";
  process.env.GEMINI_API_KEY = "test-key";
  const [{ db }, { pool }, { savePrompt }, { executeAssessment, processAssessmentJobs }, { createMessageSchema },
    { retryStatus }, { MAX_AI_ATTEMPTS, MANUAL_ATTEMPTS }, { getOperationalSnapshot }, { evaluateAlerts }, { sql }] = await Promise.all([
    import("@/lib/data/dal/db"), import("@/lib/auth"), import("@/lib/data/prompt"), import("@/lib/assessment-service"),
    import("@/lib/data/validation/chat"), import("@/lib/data/retry-status"), import("@/lib/jobs"), import("@/lib/health"),
    import("@/lib/alerts"), import("drizzle-orm"),
  ]);
  const run = `guest:attempts-${process.pid}-${Date.now()}`;
  const mine = sql`user_id like ${run + "%"}`;
  const good = () => Response.json({
    usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 100, thoughtsTokenCount: 300 },
    candidates: [{ finishReason: "STOP", content: { role: "model", parts: [{ text: JSON.stringify({
      observedSigns: ["Yellow leaves"], possibleCauses: ["Possible water stress"], followUpQuestions: ["When did it start?"],
      immediateActions: ["Check the soil"], whenToSeekHelp: "Consult an agricultural extension worker if it spreads.",
      uncertainty: { level: "medium", reason: "No photo." },
    }) }] } }],
  });
  const refuse = (status, statusText, message) => Response.json({ error: { message } }, { status, statusText });
  const realFetch = globalThis.fetch;
  let calls = 0;
  let reply = async () => refuse(503, "Service Unavailable", "overloaded");
  globalThis.fetch = async (address) => { calls += 1; return reply(String(address)); };
  const quiet = console.error;
  console.error = () => {};
  const wipe = async () => {
    await db.execute(sql`delete from ai_events where conversation_id in (select id from conversations where ${mine})`);
    await db.execute(sql`delete from conversations where ${mine}`);
    await db.execute(sql`delete from assessment_usage where ${mine}`);
  };
  t.after(async () => {
    globalThis.fetch = realFetch;
    console.error = quiet;
    await wipe();
    await pool.end();
  });

  let people = 0;
  const ask = async () => {
    const userId = `${run}-${++people}`;
    const input = createMessageSchema.parse({ conversationId: null, role: "user", content: "yellow leaves", crop: "maize" });
    const saved = await db.transaction((tx) => savePrompt(tx, userId, input));
    return { userId, conversationId: saved.conversation.id, messageId: saved.message.id, language: "English" };
  };
  const press = (question) => executeAssessment({ ...question, manual: true });
  const wait = async () => {
    await db.execute(sql`update assessment_usage set attempted_at = null where ${mine}`);
    await db.execute(sql`update assessment_jobs set available_at = now() - interval '1 minute' where ${mine}`);
  };
  const look = async ({ messageId, conversationId }) => (await db.execute(sql`
    select m.ai_attempts as tries, j.status, j.attempts, j.last_error as error,
      (select count(*)::int from assessments where message_id = m.id) as answers,
      (select count(*)::int from messages r where r.conversation_id = ${conversationId} and r.role = 'assistant') as replies,
      (select count(*)::int from ai_events where conversation_id = ${conversationId}) as events,
      (select coalesce(sum(output_tokens), 0)::int from ai_events where conversation_id = ${conversationId}) as output
    from messages m left join assessment_jobs j on j.message_id = m.id where m.id = ${messageId}`)).rows[0];

  // 1. A farmer presses Retry again and again. The count never starts over.
  const pressed = await ask();
  for (let i = 0; i < 10; i += 1) {
    await press(pressed).then((result) => assert.equal(result.queued, true), (error) => assert.equal(error.message, "exhausted"));
    await wait();
  }
  assert.deepEqual(await look(pressed), { tries: 1 + MANUAL_ATTEMPTS, status: "queued", attempts: MANUAL_ATTEMPTS, error: "provider", answers: 0, replies: 0, events: 4, output: 0 });
  assert.equal((await retryStatus(pressed.conversationId)).get(pressed.messageId).canTryNow, false);
  // The worker still has its two, then the question is closed for good.
  for (let i = 0; i < 5; i += 1) { await processAssessmentJobs(5); await wait(); }
  const closed = await look(pressed);
  assert.deepEqual([closed.tries, closed.status, closed.events], [MAX_AI_ATTEMPTS, "dead", MAX_AI_ATTEMPTS]);
  const spent = calls;
  await assert.rejects(press(pressed), /exhausted/);
  await assert.rejects(executeAssessment(pressed), /exhausted/);
  assert.equal(calls, spent);
  await wipe();

  // 2. A farmer and the worker try at the same moment. One call, one reply.
  const raced = await ask();
  await press(raced);
  await wait();
  reply = async () => { await new Promise((done) => setTimeout(done, 50)); return good(); };
  calls = 0;
  await Promise.allSettled([press(raced), processAssessmentJobs(5), press(raced), processAssessmentJobs(5)]);
  const after = await look(raced);
  assert.deepEqual([calls, after.answers, after.replies, after.tries, after.status, after.output], [1, 1, 1, 2, "succeeded", 400]);
  await wipe();

  // 3. A run is interrupted, another takes over, then the first finishes late.
  const cut = await ask();
  reply = async () => refuse(503, "Service Unavailable", "overloaded");
  await press(cut);
  await wait();
  let release;
  const held = new Promise((done) => { release = done; });
  let started;
  const reached = new Promise((done) => { started = done; });
  reply = async () => { started(); await held; return good(); };
  const first = processAssessmentJobs(5);
  await reached;
  await db.execute(sql`update assessment_usage set attempted_at = null, lease_until = now() - interval '1 second' where ${mine}`);
  await db.execute(sql`update assessment_jobs set updated_at = now() - interval '5 minutes' where ${mine}`);
  reply = async () => good();
  assert.equal((await processAssessmentJobs(5)).succeeded, 1);
  release();
  await first;
  const late = await look(cut);
  // Google was paid twice, so both are on record, but the farmer sees one reply.
  assert.deepEqual([late.answers, late.replies, late.status, late.tries, late.events, late.output], [1, 1, "succeeded", 3, 3, 800]);
  await wipe();

  // 4. The key is wrong. Nothing is used up, staff are told, and a fix brings the answer.
  const badKey = async () => refuse(400, "Bad Request", "API key not valid. Please pass a valid API key.");
  reply = badKey;
  const waiting = await ask();
  calls = 0;
  await press(waiting);
  for (let i = 0; i < 8; i += 1) { await wait(); await processAssessmentJobs(5); }
  assert.equal(calls, 9);
  const paused = await look(waiting);
  assert.deepEqual([paused.tries, paused.attempts, paused.status, paused.error], [0, 0, "queued", "config"]);
  const alert = evaluateAlerts(await getOperationalSnapshot()).find(({ key }) => key === "ai_setup");
  assert.equal(alert.severity, "critical");
  assert.doesNotMatch(alert.message, /not valid/);
  reply = async () => good();
  await wait();
  assert.equal((await processAssessmentJobs(5)).succeeded, 1);
  await wipe();

  // It does not wait for ever.
  reply = badKey;
  const forgotten = await ask();
  await press(forgotten);
  await wait();
  await db.execute(sql`update assessment_jobs set created_at = now() - interval '25 hours' where ${mine}`);
  assert.equal((await processAssessmentJobs(5)).dead, 1);
  await wipe();

  // 5. The first model name is retired. The next one answers.
  const names = [];
  reply = async (address) => {
    names.push(address);
    return names.length === 1 ? refuse(404, "Not Found", "models/old is not found for API version v1beta") : good();
  };
  const moved = await ask();
  assert.equal((await press(moved)).queued, undefined);
  assert.equal(names.length, 2);
  assert.equal((await look(moved)).tries, 1);
});
