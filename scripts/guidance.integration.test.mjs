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
  // Publishing always needs someone other than the author and submitter.
  const second = `${actor}-second`;
  const publish = (id, replaces) => db.transaction((tx) => g.publishGuidance(tx, second, id, replaces));
  const rows = async (name) => (await db.execute(sql`select * from knowledge_articles
    where lower(problem) = lower(${`${actor} ${name}`}) order by revision`)).rows;
  const state = async (name) => (await rows(name)).map((row) => `${row.revision}:${row.status}`);
  const audits = async () => (await db.execute(sql`select action, target_id, metadata from admin_audit_events
    where admin_id in (${actor}, ${second}) order by id`)).rows;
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
    await publish(item.id, null);
    return item;
  };
  t.after(async () => {
    await db.execute(sql`delete from knowledge_articles where problem ilike ${actor + "%"}`);
    await db.execute(sql`delete from admin_audit_events where admin_id like ${actor + "%"}`);
    await db.execute(sql`delete from "user" where id like ${actor + "%"}`);
    await pool.end();
  });

  await t.test("an edit adds a revision and publishing replaces the old one", async () => {
    const first = await published("flow");
    await conflict(run(g.createGuidance, content("  FLOW ")), /already has guidance/);
    await conflict(run(g.reviseGuidance, first.id, content("flow")), /Nothing was changed/);
    // An edit cannot move the article to another crop or problem.
    const edited = await run(g.reviseGuidance, first.id, content("other", { crop: "tomato", signs: "Brown spots" }));
    assert.equal(edited.crop, "pepper");
    assert.deepEqual(await state("flow"), ["1:published", "2:draft"]);
    assert.equal((await rows("flow"))[0].signs, "Spots");
    await conflict(publish(edited.id, first.id), /Send this draft to review/);
    await run(g.submitGuidance, edited.id);
    // Editing reviewed text sends it back to draft as another revision.
    const third = await run(g.reviseGuidance, edited.id, content("flow", { signs: "Dark spots" }));
    assert.deepEqual(await state("flow"), ["1:published", "2:superseded", "3:draft"]);
    await run(g.submitGuidance, third.id);
    await conflict(publish(third.id, null), /Someone else changed/);
    await publish(third.id, first.id);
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
        publish(next.id, base.id),
        rival === "edit" ? run(g.reviseGuidance, next.id, content(rival, { signs: "Newer" }))
          : publish(next.id, base.id),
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

  await t.test("the author and submitter cannot publish, and the audit names everyone", async () => {
    const item = await run(g.createGuidance, content("two people"));
    await db.transaction((tx) => g.submitGuidance(tx, second, item.id));
    for (const person of [actor, second]) {
      await conflict(db.transaction((tx) => g.publishGuidance(tx, person, item.id, null)), /someone else must publish/);
    }
    assert.deepEqual(await state("two people"), ["1:in_review"]);
    await db.transaction((tx) => g.publishGuidance(tx, `${actor}-third`, item.id, null));
    const [audit] = (await db.execute(sql`select metadata from admin_audit_events where admin_id = ${`${actor}-third`}`)).rows;
    assert.deepEqual(JSON.parse(audit.metadata), { crop: "pepper", problem: `${actor} two people`, revision: 1,
      replaced: null, author: actor, submittedBy: second, expertReview: null });
  });

  await t.test("only the assigned expert can approve, for that exact revision", async () => {
    const person = async (name, role) => {
      const id = `${actor}-${name}`;
      await db.execute(sql`insert into "user" (id, name, email, "emailVerified", role, banned, "createdAt", "updatedAt")
        values (${id}, ${`Dr ${name}`}, ${`${id}@e2e.test`}, true, ${role}, false, now(), now())`);
      return { id, name: `Dr ${name}`, role };
    };
    const [ade, bisi, farmer] = [await person("Ade", "reviewer"), await person("Bisi", "reviewer"), await person("Chi", "farmer")];
    const ask = (id, expert) => run(g.assignGuidanceReview, id, expert);
    const decide = (who, id, decision = "approved") => db.transaction((tx) => g.reviewGuidance(tx, who, id, decision, "Checked"));
    const expert = { provenance: "expert_reviewed" };
    // A name typed into the text is ignored: it proves nothing.
    const first = await run(g.createGuidance, content("expert", { ...expert, reviewer: null }));
    await conflict(ask(first.id, ade.id), /Someone else changed/);
    await run(g.submitGuidance, first.id);
    await conflict(publish(first.id, null), /assigned expert must approve/);
    await conflict(ask(first.id, farmer.id), /no longer review/);
    await conflict(ask(first.id, actor), /did not write or submit/);
    await conflict(decide(ade, first.id), /no longer waiting for you/);
    await ask(first.id, ade.id);
    await conflict(decide(bisi, first.id), /no longer waiting for you/);
    await decide(ade, first.id, "changes");
    await conflict(publish(first.id, null), /assigned expert must approve/);
    await decide(ade, first.id);
    // Moving it to another expert drops the first one's approval.
    await ask(first.id, bisi.id);
    await conflict(publish(first.id, null), /assigned expert must approve/);
    await decide(bisi, first.id);
    await publish(first.id, null);
    const [live] = await rows("expert");
    assert.deepEqual([live.status, live.reviewer, live.reviewed_at !== null], ["published", "Dr Bisi", true]);
    await conflict(decide(bisi, first.id, "changes"), /no longer waiting for you/);
    await conflict(run(g.reviseGuidance, first.id, content("expert", expert)), /Nothing was changed/);

    // New text starts without an expert, and the old approval does not count.
    const next = await run(g.reviseGuidance, first.id, content("expert", { ...expert, signs: "New signs" }));
    assert.deepEqual([next.reviewer, next.reviewedAt, next.expertId], [null, null, null]);
    await run(g.submitGuidance, next.id);
    await conflict(publish(next.id, first.id), /assigned expert must approve/);
    const [audit] = (await db.execute(sql`select metadata, target_id from admin_audit_events
      where admin_id = ${bisi.id} and action = 'review_guidance'`)).rows;
    assert.equal(audit.target_id, String(first.id));
    const { revision, role, scope, decision } = JSON.parse(audit.metadata);
    assert.deepEqual({ revision, role, scope, decision }, { revision: 1, role: "reviewer", scope: "assigned revision", decision: "approved" });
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
