// Database rehearsal: staff pause AI answers after harmful advice, then resume.
//
// Uses the real save, answer, retry and alert code with Gemini's network call
// replaced. Commits rows, deletes them, and refuses any database not on this
// computer.

import test from "node:test";
import assert from "node:assert/strict";

const url = process.env.DATABASE_URL;
const local = url && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
const skip = process.env.RUN_DB_INTEGRATION !== "1" ? "set RUN_DB_INTEGRATION=1 to run"
  : !local ? "needs a disposable local database" : false;

test("a pause stops every new answer, keeps the questions, and ends cleanly", { skip }, async (t) => {
  delete process.env.E2E_MODE;
  process.env.REQUIRE_EXPERT_GUIDANCE = "0";
  process.env.GEMINI_API_KEY = "test-key";
  const [{ db }, { pool }, { savePrompt }, { executeAssessment, processAssessmentJobs }, { createMessageSchema }, pause,
    { getOperationalSnapshot }, { evaluateAlerts }, { findPhoto }, { sql }] = await Promise.all([
    import("@/lib/data/dal/db"), import("@/lib/auth"), import("@/lib/data/prompt"), import("@/lib/assessment-service"),
    import("@/lib/data/validation/chat"), import("@/lib/data/answer-pause"), import("@/lib/health"), import("@/lib/alerts"),
    import("@/lib/data/photo-access"), import("drizzle-orm"),
  ]);
  const run = `pause-${process.pid}-${Date.now()}`;
  const [ada, bola] = [`${run}-ada`, `${run}-bola`];
  const one = async (query) => (await db.execute(query)).rows[0];
  const realFetch = globalThis.fetch;
  let calls = 0;
  let during = async () => {};
  globalThis.fetch = async () => {
    calls += 1;
    await during();
    return Response.json({ candidates: [{ finishReason: "STOP", content: { role: "model", parts: [{ text: JSON.stringify({
      observedSigns: ["Yellow leaves"], possibleCauses: ["Possible water stress"], followUpQuestions: ["When did it start?"],
      immediateActions: ["Check the soil"], whenToSeekHelp: "Consult an agricultural extension worker if it spreads.",
      uncertainty: { level: "medium", reason: "No photo." },
    }) }] } }] });
  };
  t.after(async () => {
    globalThis.fetch = realFetch;
    await db.execute(sql`delete from answer_pauses where paused_by like ${run + "%"}`);
    await db.execute(sql`delete from conversations where user_id like ${"guest:" + run + "%"}`);
    await db.execute(sql`delete from assessment_usage where user_id like ${"guest:" + run + "%"}`);
    await db.execute(sql`delete from admin_audit_events where admin_id like ${run + "%"}`);
    await db.execute(sql`delete from activity_events where user_id like ${run + "%"}`);
    await db.execute(sql`delete from "user" where id like ${run + "%"}`);
    await pool.end();
  });
  for (const id of [ada, bola]) {
    await db.execute(sql`insert into "user" (id, name, email, "emailVerified", role, banned, "createdAt", "updatedAt")
      values (${id}, ${id}, ${id + "@e2e.test"}, true, 'manager', false, now(), now())`);
  }
  let people = 0;
  const ask = async () => {
    const userId = `guest:${run}-${++people}`;
    const input = createMessageSchema.parse({ conversationId: null, role: "user", content: "yellow leaves", crop: "maize" });
    const saved = await db.transaction((tx) => savePrompt(tx, userId, input));
    return { userId, conversationId: saved.conversation.id, messageId: saved.message.id, language: "English" };
  };
  const answered = async ({ messageId }) => Boolean(await one(sql`select 1 from assessments where message_id = ${messageId}`));
  const job = ({ messageId }) => one(sql`select status, attempts, last_error from assessment_jobs where message_id = ${messageId}`);
  const stop = (who, reason = "Advice named a harmful chemical") => db.transaction((tx) => pause.pauseAnswers(tx, who, reason));
  const resume = (id) => db.transaction((tx) => pause.resumeAnswers(tx, ada, id, "Filter fixed and checked"));

  assert.equal(await pause.currentPause(), null);
  assert.equal((await getOperationalSnapshot()).pausedMinutes, null);

  // 1. Two people pause at the same moment. There is one pause.
  assert.deepEqual((await Promise.all([stop(ada), stop(bola)])).sort(), [false, true]);
  const first = await pause.currentPause();
  assert.equal(first.reason, "Advice named a harmful chemical");

  // 2. A question already saved is kept. Nothing reaches the AI.
  const waiting = await ask();
  assert.equal((await executeAssessment(waiting)).queued, true);
  assert.deepEqual([calls, await answered(waiting), await job(waiting)], [0, false, { status: "queued", attempts: 0, last_error: "paused" }]);
  assert.equal((await one(sql`select attempted_at from assessment_usage where message_id = ${waiting.messageId}`)).attempted_at, null);
  assert.deepEqual(await processAssessmentJobs(5), { processed: 0, succeeded: 0, retried: 0, dead: 0 });
  assert.equal((await job(waiting)).attempts, 0);

  // 3. The daily check reminds people that answers are still off.
  await db.execute(sql`update answer_pauses set paused_at = now() - interval '90 minutes' where id = ${first.id}`);
  const alert = evaluateAlerts(await getOperationalSnapshot()).find(({ key }) => key === "answers_paused");
  assert.deepEqual([alert.severity, alert.value], ["critical", "90"]);
  assert.doesNotMatch(alert.message, /chemical/);

  // 4. Resuming ends the pause that was shown, once. The question is then answered.
  assert.equal(await resume(first.id + 1000), false);
  assert.equal(await resume(first.id), true);
  assert.equal(await resume(first.id), false);
  assert.equal((await processAssessmentJobs(5)).succeeded, 1);
  assert.deepEqual([calls, await answered(waiting)], [1, true]);

  // 5. A pause while the AI is writing. The answer is thrown away, not shown.
  during = () => stop(bola, "Second problem");
  const inFlight = await ask();
  assert.equal((await executeAssessment(inFlight)).queued, true);
  assert.deepEqual([calls, await answered(inFlight), (await job(inFlight)).last_error], [2, false, "paused"]);
  assert.equal((await one(sql`select count(*)::int n from messages where conversation_id = ${inFlight.conversationId} and role = 'assistant'`)).n, 0);
  assert.equal((await one(sql`select count(*)::int n from ai_events where conversation_id = ${inFlight.conversationId}`)).n, 1);

  // 6. The same during a retry does not use up one of its attempts.
  await resume((await pause.currentPause()).id);
  await db.execute(sql`update assessment_usage set attempted_at = null where message_id = ${inFlight.messageId}`);
  assert.deepEqual(await processAssessmentJobs(5), { processed: 1, succeeded: 0, retried: 0, dead: 0 });
  assert.deepEqual([await answered(inFlight), await job(inFlight)], [false, { status: "queued", attempts: 0, last_error: "paused" }]);
  during = async () => {};
  await resume((await pause.currentPause()).id);
  await db.execute(sql`update assessment_usage set attempted_at = null where message_id = ${inFlight.messageId}`);
  assert.equal((await processAssessmentJobs(5)).succeeded, 1);
  assert.equal(await answered(inFlight), true);

  // 7. Each pause and restart is on record, without the staff notes.
  const log = await db.execute(sql`select action, metadata from admin_audit_events where admin_id like ${run + "%"} order by id`);
  assert.deepEqual(log.rows.map((row) => row.action), ["pause_answers", "resume_answers", "pause_answers", "resume_answers", "pause_answers", "resume_answers"]);
  assert.ok(log.rows.every((row) => row.metadata === null));

  // 8. A photo opened by its address alone leaves a trace, once an hour. A refusal and the farmer leave none.
  const { id: photo } = await one(sql`insert into message_images (message_id, cloudinary_public_id) values (${waiting.messageId}, 'f/x') returning id`);
  const user = { id: ada, role: "manager", twoFactorEnabled: true };
  for (let i = 0; i < 3; i += 1) assert.ok(await findPhoto({ user }, photo));
  assert.equal(await findPhoto({ user: { ...user, id: bola, twoFactorEnabled: false } }, photo), null);
  assert.ok(await findPhoto({ guest: { owner: waiting.userId, id: waiting.conversationId } }, photo));
  const seen = await db.execute(sql`select user_id, target_id from activity_events where action = 'view_photo' and target_id = ${waiting.conversationId}`);
  assert.deepEqual(seen.rows, [{ user_id: ada, target_id: waiting.conversationId }]);
});
