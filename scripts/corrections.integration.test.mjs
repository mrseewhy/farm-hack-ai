// Database test: who may withdraw, correct and restore an answer, and what the
// farmer and the AI see afterwards.
//
// Gemini's network call is replaced. It commits rows, deletes them, and refuses
// any database not on this computer.

import test from "node:test";
import assert from "node:assert/strict";

const url = process.env.DATABASE_URL;
const local = url && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
const skip = process.env.RUN_DB_INTEGRATION !== "1" ? "set RUN_DB_INTEGRATION=1 to run"
  : !local ? "needs a disposable local database" : false;

test("a correction replaces withdrawn advice, and restoring it takes two people", { skip }, async (t) => {
  delete process.env.E2E_MODE;
  process.env.REQUIRE_EXPERT_GUIDANCE = "0";
  process.env.GEMINI_API_KEY = "test-key";
  const [{ db }, { pool }, { savePrompt }, { executeAssessment }, { createMessageSchema }, { loadConversation },
    { saveReview }, { reviewSchema }, { readCases }, { sql }] = await Promise.all([
    import("@/lib/data/dal/db"), import("@/lib/auth"), import("@/lib/data/prompt"), import("@/lib/assessment-service"),
    import("@/lib/data/validation/chat"), import("@/lib/data/load-conversation"), import("@/lib/data/safety-reviews"),
    import("@/lib/data/validation/review"), import("@/lib/data/review-cases"), import("drizzle-orm"),
  ]);
  const owner = `guest:correction-test-${process.pid}-${Date.now()}`;
  const [ada, bola] = [`${owner}-ada`, `${owner}-bola`];
  const realFetch = globalThis.fetch;
  let sent = "";
  let action = "OLD ADVICE";
  globalThis.fetch = async (_url, init) => {
    sent = init.body;
    return Response.json({ candidates: [{ finishReason: "STOP", content: { role: "model", parts: [{ text: JSON.stringify({
      observedSigns: ["Yellow leaves"], possibleCauses: ["Possible water stress"],
      followUpQuestions: ["When did it start?"], immediateActions: [action],
      whenToSeekHelp: "Consult an agricultural extension worker if it spreads.",
      uncertainty: { level: "low", reason: "Clear." },
    }) }] } }] });
  };
  t.after(async () => {
    globalThis.fetch = realFetch;
    await db.execute(sql`delete from conversations where user_id = ${owner}`);
    await db.execute(sql`delete from assessment_usage where user_id = ${owner}`);
    await db.execute(sql`delete from admin_audit_events where admin_id like ${owner + "%"}`);
    await pool.end();
  });

  let conversationId = null;
  const ask = async (text) => {
    const input = createMessageSchema.parse({ conversationId, role: "user", content: text, crop: "yam" });
    const saved = await db.transaction((tx) => savePrompt(tx, owner, input));
    conversationId = saved.conversation.id;
    return executeAssessment({ userId: owner, conversationId, messageId: saved.message.id, language: "English" });
  };
  const answer = await ask("yellow leaves");
  action = "Check the soil";
  const id = answer.assessmentId;
  const newest = async () => (await db.execute(sql`select coalesce(max(id), 0)::int id, count(*)::int n
    from safety_reviews where assessment_id = ${id}`)).rows[0];
  const decide = async (actor, decision, { correction = "", seen } = {}) => {
    const input = reviewSchema.parse({ assessmentId: id, decision, notes: "PRIVATE NOTE", correction,
      seenReviewId: seen ?? (await newest()).id, seenReportId: 0 });
    return db.transaction((tx) => saveReview(tx, actor, input, "manager"));
  };
  const reply = async () => (await loadConversation(owner, conversationId)).messages
    .find((message) => message.id === answer.assistantMessage.id);
  const visible = async () => {
    const message = await reply();
    return [message.withdrawn, message.correction, Boolean(message.assessment)];
  };
  const waiting = async () => (await readCases(sql`c.id = ${id}`)).filter((item) => item.pending).map((item) => item.reasons);

  assert.equal(await decide(ada, "reinstate_requested"), "This advice is not withdrawn.");

  // Two decisions made from the same page: one is saved and the other is told.
  const race = await Promise.all([
    decide(ada, "unsafe", { correction: "FIRST CORRECTION", seen: 0 }), decide(bola, "approved", { seen: 0 }),
  ]);
  assert.equal(race.filter((error) => error === null).length, 1);
  assert.match(race.find((error) => error !== null), /newer decision/);
  assert.equal((await newest()).n, 1);
  assert.equal(await decide(ada, "unsafe", { correction: "NEW ADVICE" }), null);
  assert.deepEqual(await visible(), [true, "NEW ADVICE", false]);
  assert.match(await decide(bola, "approved", { seen: 0 }), /newer decision/);

  // The farmer's chat holds neither the old advice nor the private notes.
  const seen = JSON.stringify(await loadConversation(owner, conversationId));
  assert.ok(!seen.includes("OLD ADVICE") && !seen.includes("PRIVATE NOTE"));
  // The next question gives the AI the correction in place of the old advice.
  await ask("what next");
  assert.ok(sent.includes("NEW ADVICE") && !sent.includes("OLD ADVICE") && !sent.includes("PRIVATE NOTE"));

  // Neither person can restore it alone.
  assert.match(await decide(bola, "approved"), /Ask to restore it/);
  assert.equal(await decide(ada, "reinstate_requested"), null);
  assert.deepEqual(await waiting(), [["undelivered", "restore"]]);
  assert.deepEqual(await visible(), [true, "NEW ADVICE", false]);
  assert.match(await decide(ada, "approved"), /someone else must approve/);
  assert.match(await decide(bola, "reinstate_requested"), /already asked/);

  // Any other decision ends the request, so approval needs a new one.
  assert.equal(await decide(bola, "needs_follow_up"), null);
  assert.deepEqual(await visible(), [true, "NEW ADVICE", false]);
  assert.match(await decide(bola, "approved"), /Ask to restore it/);

  // Withdrawing again without a correction removes the old one.
  assert.equal(await decide(bola, "unsafe"), null);
  assert.deepEqual(await visible(), [true, null, false]);
  assert.deepEqual(await waiting(), [["undelivered"]]);
  await ask("and now");
  assert.ok(!sent.includes("NEW ADVICE") && !sent.includes("OLD ADVICE"));

  assert.equal(await decide(ada, "reinstate_requested"), null);
  assert.equal(await decide(bola, "approved"), null);
  assert.deepEqual(await visible(), [false, null, true]);
  assert.deepEqual(await waiting(), []);

  // Only a withdrawal can carry a correction, in the form and in the database.
  assert.throws(() => reviewSchema.parse({ assessmentId: id, decision: "approved", notes: "Fine", correction: "X", seenReviewId: 0, seenReportId: 0 }));
  await assert.rejects(db.execute(sql`insert into safety_reviews (assessment_id, admin_id, decision, notes, correction)
    values (${id}, ${ada}, 'approved', 'T', 'X')`));

  const audit = (await db.execute(sql`select count(*)::int n, string_agg(metadata, '') all_text from admin_audit_events
    where admin_id in (${ada}, ${bola}) and action = 'record_safety_review'`)).rows[0];
  assert.equal(audit.n, (await newest()).n);
  assert.doesNotMatch(audit.all_text, /PRIVATE NOTE|NEW ADVICE/);
});
