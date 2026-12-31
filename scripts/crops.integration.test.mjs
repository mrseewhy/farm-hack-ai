// Database test: which crop decides the guidance and history sent to the model.
//
// Runs the real save and assessment code with Gemini's network call replaced,
// so the test reads exactly what would have been sent. It commits rows, then
// deletes them, and refuses any database that is not on this computer.

import test from "node:test";
import assert from "node:assert/strict";

const url = process.env.DATABASE_URL;
const local = url && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
const skip = process.env.RUN_DB_INTEGRATION !== "1" ? "set RUN_DB_INTEGRATION=1 to run"
  : !local ? "needs a disposable local database" : false;

test("only the confirmed crop's guidance and history reach the model", { skip }, async (t) => {
  delete process.env.E2E_MODE;
  process.env.REQUIRE_EXPERT_GUIDANCE = "0";
  process.env.GEMINI_API_KEY = "test-key";
  const [{ db }, { pool }, { savePrompt }, { executeAssessment }, { createMessageSchema }, { sql }] = await Promise.all([
    import("@/lib/data/dal/db"), import("@/lib/auth"), import("@/lib/data/prompt"),
    import("@/lib/assessment-service"), import("@/lib/data/validation/chat"), import("drizzle-orm"),
  ]);
  const owner = `guest:crop-test-${process.pid}-${Date.now()}`;
  const problem = (crop) => `${owner} ${crop} problem`;
  const realFetch = globalThis.fetch;
  const sent = [];
  let down = false;
  globalThis.fetch = async (_url, init) => {
    if (down) return new Response("{}", { status: 503 });
    sent.push(JSON.stringify(JSON.parse(init.body)));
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
    await pool.end();
  });
  for (const crop of ["tomato", "pepper"]) {
    await db.execute(sql`insert into knowledge_articles
      (crop, problem, signs, distinguishing_questions, approved_actions, status, source_publisher, source_title, source_url)
      values (${crop}, ${problem(crop)}, 'Signs', 'Questions?', 'Inspect leaves', 'published', 'Test', 'Test', 'https://example.com')`);
  }

  let conversationId = null;
  const ask = async (content, crop) => {
    const input = createMessageSchema.parse({ conversationId, role: "user", content, crop });
    const saved = await db.transaction((tx) => savePrompt(tx, owner, input));
    conversationId = saved.conversation.id;
    return { userId: owner, conversationId, messageId: saved.message.id, language: "English" };
  };

  // No selection: the crop is only typed, so no guidance is assumed.
  await executeAssessment(await ask("my tomatoes look sick FIRST"));
  assert.ok(!sent[0].includes(owner));
  assert.match(sent[0], /Plant: not specified/);

  // "Tomato" finds articles filed under "tomato", and keeps the earlier turn.
  const tomato = await executeAssessment(await ask("dark rings SECOND", "Tomato"));
  assert.ok(sent[1].includes(problem("tomato")) && !sent[1].includes(problem("pepper")));
  assert.match(sent[1], /FIRST/);
  assert.ok(JSON.stringify(tomato.assessment).includes(problem("tomato")));

  // A tomato question that fails is saved for retry.
  down = true;
  const failed = await ask("stems THIRD", "tomato");
  assert.equal((await executeAssessment(failed)).queued, true);
  down = false;

  // Changing crop drops every tomato turn, including the typed one.
  await executeAssessment(await ask("leaves curl FOURTH", "pepper"));
  assert.ok(sent[2].includes(problem("pepper")) && !sent[2].includes(problem("tomato")));
  assert.doesNotMatch(sent[2], /FIRST|SECOND|THIRD/);

  // The retry still belongs to tomato although the chat has moved on.
  await db.execute(sql`update assessment_usage set attempted_at = now() - interval '1 minute' where message_id = ${failed.messageId}`);
  await executeAssessment({ ...failed, enqueueOnFailure: false });
  assert.match(sent[3], /Plant: tomato/);
  assert.ok(sent[3].includes(problem("tomato")) && !sent[3].includes(problem("pepper")));

  const { rows } = await db.execute(sql`select crop from conversations where id = ${conversationId}`);
  assert.equal(rows[0].crop, "pepper");
});
