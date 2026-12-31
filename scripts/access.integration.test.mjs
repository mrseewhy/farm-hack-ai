// Database checks for outside reviewers, two-step sign-in and account recovery.
// Commits rows, deletes them, and refuses any database not on this computer.

import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHmac } from "node:crypto";
import { promisify } from "node:util";

const url = process.env.DATABASE_URL;
const local = url && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
const skip = process.env.RUN_DB_INTEGRATION !== "1" ? "set RUN_DB_INTEGRATION=1 to run"
  : !local ? "needs a disposable local database" : false;

/** What an authenticator app shows for a setup key. */
function totp(uri, at = Date.now()) {
  const bits = [...new URL(uri).searchParams.get("secret").replace(/=+$/, "")]
    .map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("");
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const mac = createHmac("sha1", Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)))).update(counter).digest();
  return String((mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1e6).padStart(6, "0");
}

test("outside reviewers, two-step sign-in and recovery", { skip }, async (t) => {
  const [{ db }, { auth, pool }, inv, { assignCase, readCases, reviewerCase }, { saveReview }, { joinSchema }, { CONSENT_POLICY_VERSION },
    { teamReady, staffReady }, { hashPassword }, { sql }] = await Promise.all([
    import("@/lib/data/dal/db"), import("@/lib/auth"), import("@/lib/data/invitations"), import("@/lib/data/review-cases"),
    import("@/lib/data/safety-reviews"), import("@/lib/data/validation/invitation"), import("@/lib/consent"),
    import("@/lib/roles"), import("better-auth/crypto"), import("drizzle-orm"),
  ]);
  const run = `access-${process.pid}-${Date.now()}`;
  const all = async (query) => (await db.execute(query)).rows;
  const one = async (query) => (await all(query))[0];
  const write = (work) => db.transaction(work);
  const person = async (name, role, password) => {
    const id = `${run}-${name}`;
    await db.execute(sql`insert into "user" (id, name, email, "emailVerified", role, banned, "createdAt", "updatedAt")
      values (${id}, ${name}, ${id + "@e2e.test"}, true, ${role}, false, now(), now())`);
    if (password) await db.execute(sql`insert into "account" (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
      values (${id}, ${id}, 'credential', ${id}, ${await hashPassword(password)}, now(), now())`);
    return id;
  };
  t.after(async () => {
    await db.execute(sql`delete from conversations where user_id like ${run + "%"}`);
    await db.execute(sql`delete from admin_audit_events where admin_id like ${run + "%"}`);
    await db.execute(sql`delete from account_invitations where email like ${run + "%"}`);
    await db.execute(sql`delete from "user" where id like ${run + "%"}`);
    await pool.end();
  });

  await t.test("a reviewer reaches only open cases assigned to them", async () => {
    const [lead, ade, bisi] = [await person("lead", "admin"), await person("ade", "reviewer"), await person("bisi", "reviewer")];
    const { id: chat } = await one(sql`insert into conversations (user_id, title, language) values (${run + "-farmer"}, 'T', 'English') returning id`);
    const answer = async (hoursAgo = 0) => {
      const { id: message } = await one(sql`insert into messages (conversation_id, role, content, language) values (${chat}, 'user', 'Q', 'English') returning id`);
      return (await one(sql`insert into assessments (conversation_id, message_id, structured_result, model, created_at)
        values (${chat}, ${message}, '{"uncertainty":{"level":"high"}}', 'm', now() - make_interval(hours => ${hoursAgo})) returning id`)).id;
    };
    const [mine, other, late] = [await answer(), await answer(), await answer(500)];
    const nobody = { assignee: null, backup: null };
    const assign = async (id, next, was = nobody) => assert.equal(await write((tx) => assignCase(tx, lead, id, next, was)), null);
    const reach = async (who) => (await readCases(reviewerCase(who))).map(({ id }) => id).toSorted();
    const decide = (who, id, decision = "needs_follow_up", role = "reviewer", seenReviewId = 0) =>
      write((tx) => saveReview(tx, who, { assessmentId: id, decision, notes: "Checked", correction: "", seenReviewId, seenReportId: 0 }, role));

    assert.deepEqual(await reach(ade), []);
    await assign(mine, { assignee: ade, backup: bisi });
    await assign(late, { assignee: bisi, backup: ade });
    // A backup gets a case only once it is overdue.
    assert.deepEqual(await reach(ade), [mine, late].toSorted());
    assert.deepEqual(await reach(bisi), [late]);

    // The rule holds when saving, not only when listing.
    for (const [who, id] of [[ade, other], [bisi, mine]]) {
      assert.match(await decide(who, id), /no longer assigned/);
      assert.equal((await all(sql`select 1 from safety_reviews where assessment_id = ${id}`)).length, 0);
    }
    assert.equal(await decide(ade, mine), null);
    const { metadata, target_id } = await one(sql`select * from admin_audit_events where admin_id = ${ade}`);
    const saved = await one(sql`select id from safety_reviews where assessment_id = ${mine}`);
    assert.equal(target_id, String(mine));
    assert.deepEqual(JSON.parse(metadata), { decision: "needs_follow_up", reviewId: saved.id, corrected: false,
      role: "reviewer", scope: "assigned case", seenReviewId: 0, seenReportId: 0 });

    // Access ends when the case moves to someone else, closes, or the person is suspended.
    await assign(mine, { assignee: bisi, backup: null }, { assignee: ade, backup: bisi });
    assert.match(await decide(ade, mine, "approved", "reviewer", saved.id), /no longer assigned/);
    assert.equal(await decide(bisi, mine, "approved", "reviewer", saved.id), null);
    assert.deepEqual(await reach(bisi), [late]);
    await db.execute(sql`update "user" set banned = true where id = ${bisi}`);
    assert.deepEqual(await reach(bisi), []);
    // Staff are not limited to assigned cases.
    assert.equal(await decide(lead, other, "approved", "admin"), null);
  });

  // Calls the real sign-in code, keeping cookies as a browser would.
  const browser = () => {
    const jar = new Map();
    return async (name, body) => {
      const headers = new Headers({ cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") });
      const response = await auth.api[name]({ body, headers, asResponse: true })
        .catch((error) => Response.json(error.body, { status: error.statusCode }));
      for (const cookie of response.headers.getSetCookie()) {
        const [pair] = cookie.split(";");
        const at = pair.indexOf("=");
        if (/max-age=0/i.test(cookie)) jar.delete(pair.slice(0, at)); else jar.set(pair.slice(0, at), pair.slice(at + 1));
      }
      return { status: response.status, data: await response.json().catch(() => null), session: () =>
        auth.api.getSession({ headers: new Headers({ cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") }) }) };
    };
  };
  const setUp = async (page, password) => {
    const { data } = await page("enableTwoFactor", { password });
    const done = await page("verifyTOTP", { code: totp(data.totpURI) });
    assert.equal(done.status, 200);
    return { uri: data.totpURI, codes: data.backupCodes, done };
  };
  const wrong = (uri) => {
    const near = [-30_000, 0, 30_000, 60_000].map((shift) => totp(uri, Date.now() + shift));
    return ["000000", "111111", "222222", "333333", "444444"].find((code) => !near.includes(code));
  };

  await t.test("the second step is needed at every sign-in and cannot be turned off or skipped", async () => {
    const password = "a-long-password";
    const id = await person("second", "manager", password);
    const email = `${id}@e2e.test`;
    const [first, elsewhere] = [browser(), browser()];
    const before = await (await first("signInEmail", { email, password })).session();
    // A password alone signs in, but opens nothing for staff.
    assert.deepEqual([staffReady(before.user), teamReady(before.user)], [false, false]);
    const old = await elsewhere("signInEmail", { email, password });
    assert.ok(await old.session());
    const { uri, codes, done } = await setUp(first, password);
    assert.equal(staffReady((await done.session()).user), true);
    // Sessions opened with the password alone are gone.
    assert.equal(await old.session(), null);
    assert.equal((await first("disableTwoFactor", { password })).status, 403);
    assert.equal((await first("enableTwoFactor", { password })).status, 400);
    assert.equal((await first("enableTwoFactor", { password, method: "otp" })).status, 400);

    const page = browser();
    const asked = await page("signInEmail", { email, password });
    assert.equal(asked.data.twoFactorRedirect, true);
    assert.equal(await asked.session(), null);
    assert.equal((await page("verifyTOTP", { code: wrong(uri) })).status, 401);
    assert.equal((await page("verifyTOTP", { code: totp(uri), trustDevice: true })).status, 400);
    const entered = await page("verifyTOTP", { code: totp(uri) });
    assert.equal(staffReady((await entered.session()).user), true);
    assert.equal((await browser()("verifyTOTP", { code: totp(uri) })).status, 401);

    // A recovery code works once.
    for (const status of [200, 401]) {
      const lost = browser();
      await lost("signInEmail", { email, password });
      assert.equal((await lost("verifyBackupCode", { code: codes[0] })).status, status);
    }
    // Nothing usable is stored in plain text.
    const stored = JSON.stringify(await all(sql`select * from "twoFactor" where "userId" = ${id}`));
    assert.ok(codes.every((code) => !stored.includes(code)) && !stored.includes(new URL(uri).searchParams.get("secret")));
  });

  await t.test("ten wrong codes lock the second step, across sign-ins", async () => {
    const password = "a-long-password";
    const email = `${await person("locked", "admin", password)}@e2e.test`;
    const { uri } = await setUp(await (async () => { const b = browser(); await b("signInEmail", { email, password }); return b; })(), password);
    for (let round = 0; round < 2; round++) {
      const page = browser();
      await page("signInEmail", { email, password });
      for (let i = 0; i < 5; i++) assert.equal((await page("verifyTOTP", { code: wrong(uri) })).status, 401);
    }
    const page = browser();
    await page("signInEmail", { email, password });
    assert.equal((await page("verifyTOTP", { code: totp(uri) })).status, 429);
  });

  await t.test("an administrator can reset a lost sign-in, once, for the right person", async () => {
    const [lead, password] = [await person("resetter", "admin"), "the-old-password"];
    const id = await person("lost", "reviewer", password);
    const email = `${id}@e2e.test`;
    const page = browser();
    await page("signInEmail", { email, password });
    const { uri, codes, done } = await setUp(page, password);
    const member = { id, name: "lost", email, role: "reviewer" };
    const reset = () => write((tx) => inv.createRecovery(tx, lead, member));
    const use = (made, more = {}) => write((tx) => inv.acceptInvitation(tx, joinSchema.parse({ token: made.token, code: made.code,
      password: "the-new-password", language: "English", policyVersion: CONSENT_POLICY_VERSION, choices: [], ...more })));

    const stale = await reset();
    // They are signed out, but nothing else changes until the link is used.
    assert.equal(await done.session(), null);
    const still = browser();
    await still("signInEmail", { email, password });
    assert.equal((await still("verifyTOTP", { code: totp(uri) })).status, 200);
    const made = await reset();
    assert.deepEqual(await use(stale), { error: "joinInvalid" });
    assert.deepEqual(await use(made, { code: made.code === "000000" ? "000001" : "000000" }), { error: "joinCodeWrong" });
    assert.deepEqual(await inv.readInvitation(made.token), { farmer: false, recovery: true });

    const waiting = browser();
    await waiting("signInEmail", { email, password });
    assert.deepEqual(await use(made), { email });
    assert.deepEqual(await use(made), { error: "joinInvalid" });
    // The old password, phone, recovery codes, sessions and half-finished sign-in are all dead.
    assert.equal((await waiting("verifyTOTP", { code: totp(uri) })).status, 401);
    assert.equal((await waiting("verifyBackupCode", { code: codes[1] })).status, 401);
    assert.equal((await browser()("signInEmail", { email, password })).status, 401);
    assert.equal((await all(sql`select 1 from "session" where "userId" = ${id}`)).length, 0);
    const fresh = browser();
    const signedIn = await fresh("signInEmail", { email, password: "the-new-password" });
    const { user } = await signedIn.session();
    assert.deepEqual([user.id, user.role, teamReady(user)], [id, "reviewer", false]);
    const again = await setUp(fresh, "the-new-password");
    assert.equal(teamReady((await again.done.session()).user), true);
    assert.equal((await all(sql`select 1 from user_consents where user_id = ${id}`)).length, 0);

    // A reset link never works for a banned or deleted account, and never creates one.
    const banned = await reset();
    await db.execute(sql`update "user" set banned = true where id = ${id}`);
    assert.deepEqual(await use(banned), { error: "joinInvalid" });
    await db.execute(sql`update "user" set banned = false where id = ${id}`);
    const gone = await reset();
    await db.execute(sql`delete from "user" where id = ${id}`);
    assert.deepEqual(await use(gone), { error: "joinInvalid" });
    assert.equal((await all(sql`select 1 from "user" where email = ${email}`)).length, 0);
  });

  await t.test("the last administrator can be recovered from the command line", async () => {
    const id = await person("only", "admin", "forgotten-password");
    const recover = (email) => promisify(execFile)(process.execPath, ["--import", "./evaluation/loader.mjs",
      "--experimental-strip-types", "scripts/recover-admin.mjs", email], { env: { ...process.env, FARMHACK_ENV_FILE: "/dev/null" } });
    await assert.rejects(recover(`${run}-ade@e2e.test`), /Nothing was changed/);
    const { stdout } = await recover(`${id}@e2e.test`);
    const [token, code] = [stdout.match(/token=(\S+)/)[1], stdout.match(/Code: (\d{6})/)[1]];
    assert.deepEqual(await write((tx) => inv.acceptInvitation(tx, joinSchema.parse({ token, code, password: "the-new-password",
      language: "English", policyVersion: CONSENT_POLICY_VERSION, choices: [] }))), { email: `${id}@e2e.test` });
    assert.deepEqual((await all(sql`select action from activity_events where user_id = ${id} and action in ('recover_staff', 'sign_in_reset') order by id`))
      .map(({ action }) => action), ["recover_staff", "sign_in_reset"]);
  });
});
