// Database test: each answer keeps the exact guidance revisions behind it.
//
// Runs the real assessment code with Gemini's network call replaced. It
// commits rows, deletes them, and refuses any database not on this computer.

import test from "node:test";
import assert from "node:assert/strict";

const url = process.env.DATABASE_URL;
const local = url && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
const skip = process.env.RUN_DB_INTEGRATION !== "1" ? "set RUN_DB_INTEGRATION=1 to run"
  : !local ? "needs a disposable local database" : false;

test("an answer keeps the exact revisions, model and evidence behind it", { skip }, async (t) => {
  delete process.env.E2E_MODE;
  process.env.REQUIRE_EXPERT_GUIDANCE = "0";
  process.env.GEMINI_API_KEY = "test-key";
  const [{ db }, { pool }, { savePrompt }, { executeAssessment }, { createMessageSchema }, { loadConversation }, g, { PROMPT_VERSION }, { sql }] =
    await Promise.all([
      import("@/lib/data/dal/db"), import("@/lib/auth"), import("@/lib/data/prompt"), import("@/lib/assessment-service"),
      import("@/lib/data/validation/chat"), import("@/lib/data/load-conversation"), import("@/lib/data/guidance-revisions"),
      import("@/lib/monitoring"), import("drizzle-orm"),
    ]);
  const owner = `guest:source-test-${process.pid}-${Date.now()}`;
  const realFetch = globalThis.fetch;
  let blocked = false;
  let sent = "";
  globalThis.fetch = async (_url, init) => {
    sent = init.body;
    if (blocked) return Response.json({ promptFeedback: { blockReason: "SAFETY" } });
    return Response.json({ candidates: [{ finishReason: "STOP", content: { role: "model", parts: [{ text: JSON.stringify({
      observedSigns: ["Yellow leaves"], possibleCauses: ["Possible water stress"],
      followUpQuestions: ["When did it start?"], immediateActions: ["Check the soil"],
      whenToSeekHelp: "Consult an agricultural extension worker if it spreads.",
      uncertainty: { level: "medium", reason: "No photo." },
    }) }] } }] });
  };
  t.after(async () => {
    globalThis.fetch = realFetch;
    await db.execute(sql`delete from conversations where user_id = ${owner}`);
    await db.execute(sql`delete from assessment_usage where user_id = ${owner}`);
    await db.execute(sql`delete from knowledge_articles where problem like ${owner + "%"}`);
    await db.execute(sql`delete from admin_audit_events where admin_id like ${owner + "%"}`);
    await pool.end();
  });

  const run = (fn, ...args) => db.transaction((tx) => fn(tx, owner, ...args));
  const publish = (id, replaces) => db.transaction((tx) => g.publishGuidance(tx, `${owner}-second`, id, replaces));
  const content = (signs) => ({
    crop: "yam", problem: `${owner} rot`, signs, distinguishingQuestions: "When?", approvedActions: "Inspect tubers",
    provenance: "source_backed", sourcePublisher: "Test", sourceTitle: "Test", sourceUrl: "https://example.com",
  });
  let conversationId = null;
  const ask = async (text, crop) => {
    const input = createMessageSchema.parse({ conversationId, role: "user", content: text, crop });
    const saved = await db.transaction((tx) => savePrompt(tx, owner, input));
    conversationId = saved.conversation.id;
    const request = { userId: owner, conversationId, messageId: saved.message.id, language: "English" };
    return { request, result: await executeAssessment(request) };
  };
  const record = async (id) => (await db.execute(sql`select a.details, a.structured_result,
    coalesce((select json_agg(json_build_object('id', k.id, 'revision', k.revision, 'signs', k.signs) order by k.id)
      from assessment_sources s join knowledge_articles k on k.id = s.article_id
      where s.assessment_id = a.id and k.problem like ${owner + "%"}), '[]') sources
    from assessments a where a.id = ${id}`)).rows[0];

  const first = await run(g.createGuidance, content("FIRST TEXT"));
  await run(g.submitGuidance, first.id);
  await publish(first.id, null);

  const before = await ask("yellow leaves", "yam");
  assert.ok(sent.includes("FIRST TEXT"));
  assert.equal(before.result.assessment.basis, "source");
  let saved = await record(before.result.assessmentId);
  assert.deepEqual(saved.sources, [{ id: first.id, revision: 1, signs: "FIRST TEXT" }]);
  assert.equal(saved.details.promptVersion, PROMPT_VERSION);
  assert.ok(saved.details.modelUsed && saved.details.modelRequested);
  assert.deepEqual(
    [saved.details.outcome, saved.details.crop, saved.details.hasText, saved.details.photos, saved.details.earlierMessages],
    ["ok", "yam", true, { total: 0, examined: 0 }, 0],
  );
  // The label is worked out when shown, so a later approval can change it.
  assert.ok(!saved.structured_result.includes("basis"));

  // Replace the guidance. The old answer still points to the old text.
  const second = await run(g.reviseGuidance, first.id, content("SECOND TEXT"));
  await run(g.submitGuidance, second.id);
  await publish(second.id, first.id);
  const after = await ask("more yellow leaves", "yam");
  assert.deepEqual((await record(after.result.assessmentId)).sources, [{ id: second.id, revision: 2, signs: "SECOND TEXT" }]);
  assert.equal((await record(after.result.assessmentId)).details.earlierMessages, 2);
  assert.deepEqual((await record(before.result.assessmentId)).sources, saved.sources);
  await assert.rejects(db.execute(sql`delete from knowledge_articles where id = ${first.id}`));

  // A provider refusal gives a standard message, so no source is claimed.
  blocked = true;
  const refused = await ask("blocked question", "yam");
  blocked = false;
  assert.ok(sent.includes("SECOND TEXT"));
  assert.equal(refused.result.assessment.basis, null);
  saved = await record(refused.result.assessmentId);
  assert.equal(saved.details.outcome, "fallback");
  assert.deepEqual(saved.sources, []);
  assert.ok(!saved.structured_result.includes("citations"));

  // Once retired, new answers are general advice.
  await run(g.retireGuidance, second.id);
  const general = await ask("after retirement", "yam");
  assert.ok(!sent.includes("SECOND TEXT"));
  const others = (await db.execute(sql`select count(*)::int n from assessment_sources where assessment_id = ${general.result.assessmentId}`)).rows[0].n;
  assert.equal(general.result.assessment.basis, others ? "source" : "general");

  // Only the latest staff decision counts, and a retry returns the same label.
  const basis = async (id) => (await loadConversation(owner, conversationId)).messages
    .find((message) => message.id === id)?.assessment?.basis;
  const reply = before.result.assistantMessage.id;
  const decide = (decision) => db.execute(sql`insert into safety_reviews (assessment_id, admin_id, decision, notes)
    values (${before.result.assessmentId}, ${owner}, ${decision}, 'Test')`);
  assert.equal(await basis(reply), "source");
  await decide("approved");
  assert.equal(await basis(reply), "approved");
  assert.equal((await executeAssessment(before.request)).assessment.basis, "approved");
  await decide("needs_follow_up");
  assert.equal(await basis(reply), "source");
});
