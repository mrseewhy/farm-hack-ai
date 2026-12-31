// Database checks for invitations and consent: reuse, expiry, wrong codes,
// withdrawal and people with no consent history. Commits rows, deletes them,
// and refuses any database not on this computer.

import test from "node:test";
import assert from "node:assert/strict";

const url = process.env.DATABASE_URL;
const local = url && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
const skip = process.env.RUN_DB_INTEGRATION !== "1" ? "set RUN_DB_INTEGRATION=1 to run"
  : !local ? "needs a disposable local database" : false;

test("invitations and consent", { skip }, async (t) => {
  const [{ db }, { auth, pool }, inv, consents, { reserveUsage }, { joinSchema }, { CONSENT_POLICY_VERSION }, { runRetentionCleanup }, { sql }] =
    await Promise.all([
      import("@/lib/data/dal/db"), import("@/lib/auth"), import("@/lib/data/invitations"), import("@/lib/data/consents"),
      import("@/lib/assessment-usage"), import("@/lib/data/validation/invitation"), import("@/lib/consent"),
      import("@/lib/retention-service"), import("drizzle-orm"),
    ]);
  const run = `inv-${process.pid}-${Date.now()}`;
  const mail = (name) => `${run}-${name}@e2e.test`;
  const [admin, manager] = [`${run}-admin`, `${run}-manager`];
  const write = (work) => db.transaction(work);
  const all = async (query) => (await db.execute(query)).rows;
  const person = (id, role) => db.execute(sql`insert into "user" (id, name, email, "emailVerified", role, banned, "createdAt", "updatedAt")
    values (${id}, ${id}, ${id + "@e2e.test"}, true, ${role}, false, now(), now())`);
  t.after(async () => {
    const ids = sql`select id from "user" where email like ${run + "%"}`;
    await db.execute(sql`delete from user_consents where user_id in (${ids})`);
    await db.execute(sql`delete from assessment_usage where user_id in (${ids})`);
    await db.execute(sql`delete from conversations where user_id in (${ids})`);
    await db.execute(sql`delete from account_invitations where email like ${run + "%"}`);
    await db.execute(sql`delete from "user" where email like ${run + "%"}`);
    await pool.end();
  });
  await person(admin, "admin");
  await person(manager, "manager");

  const invite = async (name, role = "farmer", actor = admin) => {
    const made = await write((tx) => inv.createInvitation(tx, actor, { name, email: mail(name), role }));
    assert.equal(made.error, undefined);
    return made;
  };
  const join = (made, more = {}) => write((tx) => inv.acceptInvitation(tx, joinSchema.parse({
    token: made.token, code: made.code, password: "my-own-password", language: "Hausa",
    policyVersion: CONSENT_POLICY_VERSION, choices: [], ...more })));
  const wrong = (code) => code === "000000" ? "000001" : "000000";
  const count = async (name) => (await all(sql`select 1 from "user" where email = ${mail(name)}`)).length;

  await t.test("joining sets a personal password and only the chosen consents, once", async () => {
    const made = await invite("amina");
    // Nothing that works is stored, and nobody has an account yet.
    assert.doesNotMatch(JSON.stringify(await all(sql`select * from account_invitations where id = ${made.id}`)), new RegExp(`${made.token}|"${made.code}"`));
    assert.equal(await count("amina"), 0);
    assert.deepEqual(await inv.readInvitation(made.token), { farmer: true, recovery: false });
    const results = await Promise.all([join(made, { choices: ["research"] }), join(made, { choices: ["pilot"] })]);
    assert.deepEqual(results.map((r) => r.error ?? "ok").sort(), ["joinInvalid", "ok"]);
    const kept = results[0].error ? "pilot" : "research";
    const rows = await all(sql`select consent_key, policy_version, source, revoked_at from user_consents where user_id = ${made.id} order by id`);
    assert.deepEqual(rows, ["data_processing", kept].map((consent_key) =>
      ({ consent_key, policy_version: CONSENT_POLICY_VERSION, source: "invitation", revoked_at: null })));
    // Reuse is refused, and the password works.
    assert.equal(await inv.readInvitation(made.token), null);
    assert.deepEqual(await join(made), { error: "joinInvalid" });
    const signedIn = await auth.api.signInEmail({ body: { email: mail("amina"), password: "my-own-password" } });
    assert.equal(signedIn.user.id, made.id);
    assert.equal(signedIn.user.preferredLanguage, "Hausa");
  });

  await t.test("wrong codes are counted and the fifth locks the invitation", async () => {
    const made = await invite("bala");
    for (const expected of ["joinCodeWrong", "joinCodeWrong", "joinCodeWrong", "joinCodeWrong", "joinInvalid"]) {
      assert.deepEqual(await join(made, { code: wrong(made.code) }), { error: expected });
    }
    assert.deepEqual(await join(made), { error: "joinInvalid" });
    // A new link works, and the locked one stays dead.
    const fresh = await write((tx) => inv.renewInvitation(tx, admin, made.id));
    assert.deepEqual(await join(made), { error: "joinInvalid" });
    assert.deepEqual(await join(fresh), { email: mail("bala") });
  });

  await t.test("a code from another invitation does not work", async () => {
    const [one, two] = [await invite("code-one"), await invite("code-two")];
    if (one.code !== two.code) assert.deepEqual(await join({ token: one.token, code: two.code }), { error: "joinCodeWrong" });
  });

  await t.test("expired, cancelled and duplicate invitations are refused", async () => {
    const made = await invite("chidi");
    assert.match((await write((tx) => inv.createInvitation(tx, admin, { name: "x", email: mail("chidi"), role: "farmer" }))).error, /already has an invitation/);
    assert.match((await write((tx) => inv.createInvitation(tx, admin, { name: "x", email: `${manager}@e2e.test`, role: "farmer" }))).error, /already registered/);
    await db.execute(sql`update account_invitations set expires_at = now() where id = ${made.id}`);
    assert.equal(await inv.readInvitation(made.token), null);
    assert.deepEqual(await join(made), { error: "joinInvalid" });
    await db.execute(sql`delete from account_invitations where id = ${made.id}`);
    assert.deepEqual(await join(made), { error: "joinInvalid" });
    assert.equal(await count("chidi"), 0);
  });

  await t.test("an invitation stops working when its sender loses access", async () => {
    const staff = await invite("deputy", "manager", admin);
    const farmer = await invite("dayo", "farmer", manager);
    await db.execute(sql`update "user" set banned = true where id = ${manager}`);
    assert.deepEqual(await join(farmer), { error: "joinInvalid" });
    await db.execute(sql`update "user" set banned = false where id = ${manager}`);
    await db.execute(sql`update "user" set role = 'manager' where id = ${admin}`);
    assert.deepEqual(await join(staff), { error: "joinInvalid" });
    await db.execute(sql`update "user" set role = 'admin' where id = ${admin}`);
    assert.deepEqual(await join(farmer), { email: mail("dayo") });
    // Staff have no optional farmer choices, even in a forged request.
    assert.deepEqual(await join(staff, { choices: ["pilot"] }), { email: mail("deputy") });
    assert.deepEqual(await consents.readChoices(staff.id), []);
  });

  await t.test("someone who signed up while invited keeps their own account", async () => {
    const made = await invite("efe");
    await db.execute(sql`insert into "user" (id, name, email, "emailVerified", role, "createdAt", "updatedAt")
      values (${run + "-efe"}, 'Own', ${mail("efe")}, false, 'farmer', now(), now())`);
    assert.deepEqual(await join(made), { error: "joinRegistered" });
    assert.deepEqual(await all(sql`select name from "user" where email = ${mail("efe")}`), [{ name: "Own" }]);
  });

  await t.test("missing history is not consent, and an old version needs a new decision", async () => {
    const id = `${run}-old`;
    await person(id, "farmer");
    const accepted = (version) => write((tx) => consents.hasAccepted(tx, id, version));
    assert.equal(await accepted(), false);
    await assert.rejects(reserveUsage(id, 930000001), { message: "policy" });
    assert.deepEqual(await all(sql`select 1 from user_consents where user_id = ${id}`), []);
    await db.execute(sql`insert into user_consents (user_id, policy_version) values (${id}, '2026-12-18')`);
    assert.deepEqual([await accepted(), await accepted("any")], [false, true]);
    // Two taps record one decision and leave the old record as it was.
    const taps = await Promise.all([1, 2].map(() => write((tx) => consents.giveConsent(tx, id, "data_processing", "chat"))));
    assert.deepEqual(taps.sort(), [false, true]);
    assert.equal(await accepted(), true);
    assert.deepEqual((await all(sql`select policy_version v, revoked_at r from user_consents where user_id = ${id} order by id`)),
      [{ v: "2026-12-18", r: null }, { v: CONSENT_POLICY_VERSION, r: null }]);
  });

  await t.test("withdrawal stops questions and the queue, and keeps chats and other choices", async () => {
    const made = await invite("funke");
    await join(made, { choices: ["pilot", "follow_up"] });
    const [{ id: chat }] = await all(sql`insert into conversations (user_id, title, language) values (${made.id}, 'T', 'English') returning id`);
    const [{ id: message }] = await all(sql`insert into messages (conversation_id, role, content) values (${chat}, 'user', 'x') returning id`);
    await db.execute(sql`insert into assessment_jobs (conversation_id, message_id, user_id) values (${chat}, ${message}, ${made.id})`);
    // One choice can stop without touching the others.
    assert.equal(await write((tx) => consents.stopConsent(tx, made.id, "pilot")), true);
    assert.deepEqual(await consents.readChoices(made.id), ["follow_up"]);
    assert.equal(await write((tx) => consents.hasAccepted(tx, made.id)), true);
    assert.equal((await all(sql`select 1 from assessment_jobs where user_id = ${made.id}`)).length, 1);

    assert.equal(await write((tx) => consents.stopConsent(tx, made.id, "data_processing")), true);
    assert.equal(await write((tx) => consents.stopConsent(tx, made.id, "data_processing")), false);
    await assert.rejects(reserveUsage(made.id, message), { message: "policy" });
    assert.equal((await all(sql`select 1 from assessment_jobs where user_id = ${made.id}`)).length, 0);
    assert.equal((await all(sql`select 1 from messages where conversation_id = ${chat}`)).length, 1);
    assert.deepEqual(await consents.readChoices(made.id), ["follow_up"]);
    // Accepting again adds a record. The withdrawal stays on file.
    await write((tx) => consents.giveConsent(tx, made.id, "data_processing", "profile"));
    assert.ok(await reserveUsage(made.id, message));
    assert.equal((await all(sql`select 1 from user_consents where user_id = ${made.id} and consent_key = 'data_processing'`)).length, 2);
  });

  await t.test("the daily cleanup deletes invitations 30 days after they were sent", async () => {
    const [old, recent] = [await invite("gone"), await invite("kept")];
    await db.execute(sql`update account_invitations set sent_at = now() - interval '31 days' where id = ${old.id}`);
    await runRetentionCleanup();
    assert.deepEqual(await all(sql`select id from account_invitations where id in (${old.id}, ${recent.id})`), [{ id: recent.id }]);
  });
});
