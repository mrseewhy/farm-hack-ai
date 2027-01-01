// Database test: the results page counts each question once, and its totals are right.
// Needs the counted tables to be empty, so it clears them. Refuses any database not on this computer.

import test from "node:test";
import assert from "node:assert/strict";

const url = process.env.DATABASE_URL;
const local = url && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
const skip = process.env.RUN_DB_INTEGRATION !== "1" ? "set RUN_DB_INTEGRATION=1 to run"
  : !local ? "needs a disposable local database" : false;

test("results: first answers, return visits, claims, incidents, follow-up and cost", { skip }, async (t) => {
  const [{ db }, { pool }, { getResults }, { savePrompt }, { createMessageSchema }, { sql }] = await Promise.all([
    import("@/lib/data/dal/db"), import("@/lib/auth"), import("@/lib/data/results"), import("@/lib/data/prompt"),
    import("@/lib/data/validation/chat"), import("drizzle-orm"),
  ]);
  const clear = async () => { for (const table of ["conversations", "question_metrics", "ai_events", "service_costs", "guest_refusals", "assessment_usage"]) await db.execute(sql`delete from ${sql.identifier(table)}`); };
  await clear();
  t.after(async () => { await clear(); await pool.end(); });

  const ask = async (who, language = "English") => {
    const { message, conversation } = await db.transaction((tx) => savePrompt(tx, who, createMessageSchema.parse({ conversationId: null, role: "user", content: "Spots", language })));
    return { question: message.id, chat: conversation.id };
  };
  const moveBack = (days) => db.execute(sql`update question_metrics set asked_at = asked_at - ${days} * interval '1 day', next_at = next_at - ${days} * interval '1 day', returned_at = returned_at - ${days} * interval '1 day'`);
  const attempt = (question, outcome, cost = 1000) => db.execute(sql`insert into ai_events (case_id, prompt_version, model_requested, outcome, estimated_cost_micro_usd)
    select id, 'test', 'test', ${outcome}, ${cost} from question_metrics where message_id = ${question}`);
  const answer = async ({ question, chat }, age = "0 days") => {
    const { rows: [{ id: reply }] } = await db.execute(sql`insert into messages (conversation_id, role, content) values (${chat}, 'assistant', 'Advice') returning id`);
    return (await db.execute(sql`insert into assessments (conversation_id, message_id, assistant_message_id, structured_result, model, created_at)
      values (${chat}, ${question}, ${reply}, '{"uncertainty":{"level":"high"}}', 'test', now() at time zone 'UTC' - ${age}::interval) returning id`)).rows[0].id;
  };

  // Nothing yet. No division by zero, and no made-up numbers.
  const empty = await getResults(7);
  assert.deepEqual([empty.everyone.questions, empty.groups, empty.service.fix, empty.followUp.due, empty.costs, empty.model.resolved, empty.service.since], [0, [], null, 0, [], 0, null]);

  // Ada failed twice, then got advice. One question, three attempts, all paid for.
  const ada = await ask("ada", "Hausa");
  for (const outcome of ["error", "error", "ok"]) await attempt(ada.question, outcome);
  const adas = await answer(ada, "4 days");
  await db.execute(sql`insert into safety_reviews (assessment_id, admin_id, decision, notes) values (${adas}, 'x', 'approved', 'n')`);
  await db.execute(sql`update question_metrics set helpful = 'yes' where message_id = ${ada.question}`);
  await db.execute(sql`insert into crop_checks (assessment_id, action, change, visit) values (${adas}, 'none', 'worse', 'yes')`);
  // Bola only got the standard referral message. Chidi's chat is deleted later.
  const bola = await ask("bola");
  await attempt(bola.question, "fallback");
  await answer(bola, "3 days");
  const chidi = await ask("chidi");
  await attempt(chidi.question, "ok");
  // A guest saves their chat to an account, and another does not.
  const saved = await ask("guest:one");
  await ask("guest:two");
  await db.execute(sql`update conversations set user_id = 'dayo' where id = ${saved.chat}`);

  // Eight days pass. Ada asks again at once, Dayo after that, in the chat they saved. Bola never does.
  await moveBack(6);
  await ask("ada", "Hausa");
  await moveBack(2);
  await ask("dayo");
  await db.execute(sql`delete from conversations where id = ${chidi.chat}`);

  const { everyone, groups, followUp, model } = await getResults(30);
  assert.deepEqual([everyone.questions, everyone.first, everyone.answered, everyone.firstAnswered, everyone.firstAccepted, everyone.firstHelped], [7, 5, 2, 2, 1, 1]);
  assert.deepEqual([everyone.claimed, everyone.week, everyone.weekDue, everyone.month, everyone.monthDue], [1, 1, 5, 0, 0]);
  // The same numbers, split.
  for (const key of ["questions", "first", "answered", "claimed", "week", "weekDue"]) assert.equal(groups.reduce((sum, row) => sum + row[key], 0), everyone[key], key);
  assert.deepEqual(groups.filter(({ language }) => language === "Hausa").map(({ channel, questions, first, week }) => [channel, questions, first, week]), [["account", 2, 1, 1]]);
  // People who did not reply are counted.
  assert.deepEqual([followUp.due, followUp.replied, followUp.worse, followUp.none, followUp.visited, followUp.better], [2, 1, 1, 1, 1, 0]);
  // Five attempts for three questions. Only Ada's has advice and no open case.
  assert.deepEqual([model.attempts, model.questions, model.resolved, model.dollars], [5, 3, 1, 0.005]);

  // 30 days after the first questions. Coming back means a later day.
  await moveBack(24);
  const quarter = (await getResults(90)).everyone;
  assert.deepEqual([quarter.month, quarter.monthDue, quarter.week], [2, 5, 1]);
  assert.equal((await getResults(7)).everyone.questions, 0);

  // A report, then a withdrawal six hours later. An older one is outside the period.
  await db.execute(sql`insert into answer_reports (assessment_id, source, reason, created_at) values (${adas}, 'report', 'harmful', now() at time zone 'UTC' - interval '10 hours')`);
  await db.execute(sql`insert into safety_reviews (assessment_id, admin_id, decision, notes, created_at) values (${adas}, 'x', 'unsafe', 'n', now() at time zone 'UTC' - interval '4 hours')`);
  await db.execute(sql`insert into guest_refusals values ((now() at time zone 'Africa/Lagos')::date, 'network', 3), ((now() at time zone 'Africa/Lagos')::date - 20, 'full', 9)`);
  await db.execute(sql`insert into service_costs (day, kind, naira, minutes, added_by) values ((now() at time zone 'Africa/Lagos')::date, 'staff', 5000, 90, 'x'),
    ((now() at time zone 'Africa/Lagos')::date, 'staff', 1000, null, 'x'), ((now() at time zone 'Africa/Lagos')::date - 20, 'ai', 700, null, 'x')`);
  const week = await getResults(7);
  assert.deepEqual([week.service.answers, week.service.reports, week.service.serious, week.service.withdrawn, Math.round(week.service.fix)], [2, 1, 1, 1, 6]);
  assert.deepEqual([week.service.network, week.service.full], [3, 0]);
  assert.deepEqual(week.costs, [{ kind: "staff", naira: 6000, minutes: 90 }]);
  assert.deepEqual((await getResults(30)).costs.map(({ kind, naira }) => [kind, naira]).toSorted(), [["ai", 700], ["staff", 6000]]);
  await assert.rejects(db.execute(sql`insert into service_costs (day, kind, naira, added_by) values (now(), 'staff', -1, 'x')`));
});
