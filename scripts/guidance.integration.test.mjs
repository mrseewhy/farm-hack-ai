// Database test: guidance revisions, publishing and two editors at once.
//
// Uses separate committed transactions, because a race cannot be tested inside
// one. It deletes its rows and refuses any database not on this computer.

import test from "node:test";
import assert from "node:assert/strict";

const url = process.env.DATABASE_URL;
const local = url && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
const skip = process.env.RUN_DB_INTEGRATION !== "1" ? "set RUN_DB_INTEGRATION=1 to run"
  : !local ? "needs a disposable local database" : false;

test("guidance revisions stay safe when staff edit, publish and retire", { skip }, async (t) => {
  process.env.REQUIRE_EXPERT_GUIDANCE = "0";
  const [{ db }, { pool }, g, { sql }] = await Promise.all([
    import("@/lib/data/dal/db"), import("@/lib/auth"), import("@/lib/data/guidance-revisions"), import("drizzle-orm"),
  ]);
  const actor = `guidance-test-${process.pid}-${Date.now()}`;
  const run = (fn, ...args) => db.transaction((tx) => fn(tx, actor, ...args));
  const rows = async (name) => (await db.execute(sql`select * from knowledge_articles
    where lower(problem) = lower(${`${actor} ${name}`}) order by revision`)).rows;
  const state = async (name) => (await rows(name)).map((row) => `${row.revision}:${row.status}`);
  const audits = async () => (await db.execute(sql`select action, target_id, metadata from admin_audit_events
    where admin_id = ${actor} order by id`)).rows;
  const content = (name, extra = {}) => ({
    crop: "pepper", problem: `${actor} ${name}`, signs: "Spots", distinguishingQuestions: "When?",
    approvedActions: "Inspect leaves", provenance: "source_backed", reviewer: null, reviewedAt: null,
    sourcePublisher: "Fixture", sourceTitle: "Test", sourceUrl: "https://example.com", sourceAccessedAt: null,
    sourceLicense: null, ...extra,
  });
  const conflict = (promise, pattern) => assert.rejects(promise, (error) =>
    error instanceof g.GuidanceConflict && pattern.test(error.message));
  const published = async (name, extra) => {
    const item = await run(g.createGuidance, content(name, extra));
    await run(g.submitGuidance, item.id);
    await run(g.publishGuidance, item.id, null);
    return item;
  };
  t.after(async () => {
    await db.execute(sql`delete from knowledge_articles where problem ilike ${actor + "%"}`);
    await db.execute(sql`delete from admin_audit_events where admin_id = ${actor}`);
    await pool.end();
  });

  await t.test("an edit adds a revision and publishing replaces the old one", async () => {
    const first = await published("flow");
    await conflict(run(g.createGuidance, content("  FLOW ")), /already has guidance/);
    await conflict(run(g.reviseGuidance, first.id, content("flow")), /Nothing was changed/);
    // An edit cannot move the article to another crop or problem.
    const second = await run(g.reviseGuidance, first.id, content("other", { crop: "tomato", signs: "Brown spots" }));
    assert.equal(second.crop, "pepper");
    assert.deepEqual(await state("flow"), ["1:published", "2:draft"]);
    assert.equal((await rows("flow"))[0].signs, "Spots");
    await conflict(run(g.publishGuidance, second.id, first.id), /Send this draft to review/);
    await run(g.submitGuidance, second.id);
    // Editing reviewed text sends it back to draft as another revision.
    const third = await run(g.reviseGuidance, second.id, content("flow", { signs: "Dark spots" }));
    assert.deepEqual(await state("flow"), ["1:published", "2:superseded", "3:draft"]);
    await run(g.submitGuidance, third.id);
    await conflict(run(g.publishGuidance, third.id, null), /Someone else changed/);
    await run(g.publishGuidance, third.id, first.id);
    assert.deepEqual(await state("flow"), ["1:superseded", "2:superseded", "3:published"]);
    const last = (await audits()).at(-1);
    assert.equal(last.action, "publish_guidance");
    assert.equal(last.target_id, String(third.id));
    assert.equal(JSON.parse(last.metadata).replaced, 1);
  });

  await t.test("of two editors, exactly one saves", async () => {
    const base = await published("editors");
    for (const from of [base, null]) {
      const start = from ?? (await rows("editors")).at(-1);
      const before = (await audits()).length;
      const results = await Promise.allSettled(["Editor A", "Editor B"].map((signs) =>
        run(g.reviseGuidance, start.id, content("editors", { signs: `${signs} ${start.id}` }))));
      assert.deepEqual(results.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
      assert.ok(results.find((r) => r.reason).reason instanceof g.GuidanceConflict);
      assert.equal((await audits()).length, before + 1);
    }
    assert.deepEqual(await state("editors"), ["1:published", "2:superseded", "3:draft"]);
    const created = await Promise.allSettled([1, 2].map(() => run(g.createGuidance, content("created twice"))));
    assert.deepEqual(created.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
  });

  await t.test("publishing races an edit or another publish without two active", async () => {
    for (const rival of ["edit", "publish"]) {
      const base = await published(rival);
      const next = await run(g.reviseGuidance, base.id, content(rival, { signs: "New signs" }));
      await run(g.submitGuidance, next.id);
      const results = await Promise.allSettled([
        run(g.publishGuidance, next.id, base.id),
        rival === "edit" ? run(g.reviseGuidance, next.id, content(rival, { signs: "Newer" }))
          : run(g.publishGuidance, next.id, base.id),
      ]);
      const active = (await rows(rival)).filter((row) => row.status === "published");
      assert.equal(active.length, 1);
      if (rival === "publish") assert.deepEqual(results.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
      // Whichever came first, unreviewed text was not published.
      assert.notEqual(active[0].signs, "Newer");
    }
  });

  await t.test("a failed audit undoes the publish", async () => {
    const base = await published("audit");
    const next = await run(g.reviseGuidance, base.id, content("audit", { signs: "Changed" }));
    await run(g.submitGuidance, next.id);
    const before = await state("audit");
    await assert.rejects(db.transaction((tx) => g.publishGuidance(tx, null, next.id, base.id)));
    assert.deepEqual(await state("audit"), before);
  });

  await t.test("guidance can be retired without a replacement and brought back", async () => {
    const base = await published("retire");
    const draft = await run(g.reviseGuidance, base.id, content("retire", { signs: "Unwanted" }));
    await run(g.retireGuidance, draft.id);
    assert.deepEqual(await state("retire"), ["1:published", "2:retired"]);
    await run(g.retireGuidance, base.id);
    assert.deepEqual(await state("retire"), ["1:retired", "2:retired"]);
    await conflict(run(g.retireGuidance, base.id), /Someone else changed/);
    const back = await run(g.reviseGuidance, draft.id, content("retire", { signs: "Unwanted" }));
    assert.equal(back.revision, 3);
  });

  await t.test("an expert's approval does not carry over to changed text", async () => {
    const expert = { provenance: "expert_reviewed", reviewer: "Dr Test", reviewedAt: new Date("2026-01-02") };
    const base = await published("expert", expert);
    const next = await run(g.reviseGuidance, base.id, content("expert", { ...expert, signs: "New signs" }));
    assert.equal(next.reviewer, null);
    await run(g.submitGuidance, next.id);
    await conflict(run(g.publishGuidance, next.id, base.id), /name of the qualified reviewer.*date/);
    await run(g.publishGuidance, next.id, base.id, { reviewer: "Dr New", reviewedAt: new Date("2026-02-03") });
    assert.equal((await rows("expert")).at(-1).reviewer, "Dr New");
  });

  await t.test("the database itself refuses a second active or open revision", async () => {
    await published("rules");
    for (const status of ["published", "unknown"]) {
      await assert.rejects(db.execute(sql`insert into knowledge_articles
        (crop, problem, signs, distinguishing_questions, approved_actions, status, revision)
        values ('pepper', ${`${actor} RULES`}, 'a', 'b', 'c', ${status}, 9)`));
    }
  });
});
