// Database test: restoring a backup does not bring back what people deleted.
//
// Copies the test database twice on this computer, and drops both copies after.

import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";

const url = process.env.DATABASE_URL;
const local = url && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
const skip = process.env.RUN_DB_INTEGRATION !== "1" ? "set RUN_DB_INTEGRATION=1 to run"
  : !local ? "needs a disposable local database" : false;

test("a restored backup has its deletions, withdrawals and bans applied again", { skip }, async (t) => {
  const at = (name) => Object.assign(new URL(url), { pathname: `/${name}` }).toString();
  const source = new URL(url).pathname.slice(1);
  const live = `recovery_live_${process.pid}`;
  const backup = `recovery_backup_${process.pid}`;
  const admin = new pg.Client({ connectionString: at("postgres") });
  await admin.connect();
  const pools = [];
  const open = (name) => { const pool = new pg.Pool({ connectionString: at(name) }); pool.on("error", () => {}); pools.push(pool); return pool; };
  // Dropping a copy may cut off a connection that is still closing. The pools expect that.
  t.after(async () => {
    await Promise.all(pools.map((pool) => pool.end().catch(() => {})));
    for (const name of [live, backup]) await admin.query(`drop database if exists ${name} with (force)`);
    await admin.end();
  });
  await admin.query(`create database ${live} template ${source}`);

  // People, chats and photos before the backup.
  const before = new pg.Client({ connectionString: at(live) });
  await before.connect();
  await before.query(`truncate conversations, enquiries, "user", photo_deletions, deletion_log, user_consents restart identity cascade`);
  for (const id of ["stays", "leaves", "banned"]) {
    await before.query(`insert into "user" (id, name, email, "emailVerified", role, banned, "createdAt", "updatedAt") values ($1, $1, $1 || '@e2e.test', true, 'farmer', false, now(), now())`, [id]);
    await before.query(`insert into account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt") values ($1, $1, 'credential', $1, 'old', now(), now())`, [id]);
  }
  await before.query(`insert into session (id, "userId", token, "expiresAt", "createdAt", "updatedAt") values ('s', 'banned', 's', now() + interval '1 day', now(), now())`);
  await before.query(`insert into user_consents (user_id, consent_key, policy_version) values ('stays', 'research', 'test')`);
  const chat = async (owner, title) => {
    const { rows: [{ id }] } = await before.query(`insert into conversations (user_id, title) values ($1, $2) returning id`, [owner, title]);
    const { rows: [{ id: message }] } = await before.query(`insert into messages (conversation_id, role, content) values ($1, 'user', 'Spots') returning id`, [id]);
    await before.query(`insert into message_images (message_id, cloudinary_public_id) values ($1, $2)`, [message, title]);
    const { rows: [{ id: answer }] } = await before.query(`insert into assessments (conversation_id, message_id, structured_result, model) values ($1, $2, '{}', 'test') returning id`, [id, message]);
    return { id, message, answer };
  };
  const kept = await chat("stays", "kept");
  const deleted = await chat("stays", "deleted");
  const guest = await chat("guest:one", "guest");
  await chat("leaves", "account");
  const lost = await chat("stays", "lost by accident");
  await before.query(`insert into contact_permissions (assessment_id, method, contact) values ($1, 'call', '0800')`, [kept.answer]);
  await before.query(`insert into enquiries (name, email, topic, message) values ('A', 'a@e2e.test', 'general', 'Keep'), ('B', 'b@e2e.test', 'privacy', 'Delete')`);
  await before.end();
  await admin.query(`create database ${backup} template ${live}`);

  // Since the backup: deletions through the app's own code, and other changes.
  process.env.DATABASE_URL = at(live);
  const [{ db }, { pool }, { deleteChat }, { removeAccount }, { logDeletion }, { reapplyDeletions }, { v2: cloudinary }] = await Promise.all([
    import("@/lib/data/dal/db"), import("@/lib/auth"), import("@/lib/data/delete-chat"), import("@/lib/data/delete-account"),
    import("@/lib/data/deletion-log"), import("@/lib/data/reapply-deletions"), import("cloudinary"),
  ]);
  pools.push(pool);
  t.mock.method(cloudinary.uploader, "destroy", async () => ({ result: "ok" }));
  await deleteChat("stays", deleted.id);
  await deleteChat("guest:one", guest.id);
  await db.transaction((tx) => removeAccount(tx, "leaves"));
  await db.transaction(async (tx) => { await tx.execute(`delete from enquiries where message = 'Delete'`); await logDeletion(tx, "enquiry", "2"); });
  await pool.query(`update "user" set banned = true where id = 'banned'`);
  await pool.query(`update account set password = 'new' where id = 'stays'`);
  await pool.query(`update user_consents set revoked_at = now()`);
  await pool.query(`update contact_permissions set contact = null, ended_at = now()`);
  const { rows: [decision] } = await pool.query(`insert into safety_reviews (assessment_id, admin_id, decision, notes) values ($1, 'staff', 'unsafe', 'Wrong dose') returning *`, [kept.answer]);
  await pool.query(`insert into photo_deletions (public_id) values ('leftover') on conflict do nothing`);
  const { rows: [{ id: late }] } = await pool.query(`insert into messages (conversation_id, role, content) values ($1, 'user', 'New photo') returning id`, [kept.id]);
  await pool.query(`insert into message_images (message_id, cloudinary_public_id) values ($1, 'after-backup')`, [late]);
  // The accident that makes the backup necessary. Nobody asked for this one.
  await pool.query(`delete from conversations where id = $1`, [lost.id]);

  const last = open(live);
  const restored = open(backup);
  const titles = async () => (await restored.query(`select title from conversations order by id`)).rows.map(({ title }) => title);
  const all = ["kept", "deleted", "guest", "account", "lost by accident"];
  assert.deepEqual(await titles(), all);
  const expected = {
    chats: 2, accounts: 1, enquiries: 1, accountsUpdated: 1, passwords: 1, consents: 1, contactNumbers: 1, decisions: 1,
    photosListed: 2, signedOut: 1, chatsToCheck: [lost.id],
  };
  // Looking first changes nothing.
  assert.deepEqual(await reapplyDeletions(last, restored), expected);
  assert.deepEqual(await titles(), all);

  assert.deepEqual(await reapplyDeletions(last, restored, { apply: true }), expected);
  assert.deepEqual(await titles(), ["kept", "lost by accident"]);
  const one = async (query) => (await restored.query(query)).rows;
  assert.deepEqual(await one(`select id, banned from "user" order by id`), [{ id: "banned", banned: true }, { id: "stays", banned: false }]);
  assert.deepEqual(await one(`select password from account where id = 'stays'`), [{ password: "new" }]);
  assert.deepEqual(await one(`select message from enquiries`), [{ message: "Keep" }]);
  assert.deepEqual(await one(`select contact, ended_at is not null as ended from contact_permissions`), [{ contact: null, ended: true }]);
  assert.equal((await one(`select revoked_at from user_consents`))[0].revoked_at !== null, true);
  // The withdrawal is the same one, with the same time, and the next decision gets a new number.
  assert.deepEqual(await one(`select * from safety_reviews`), [decision]);
  const [{ id: next }] = await one(`insert into safety_reviews (assessment_id, admin_id, decision, notes) values (${kept.answer}, 'staff', 'unsafe', 'x') returning id`);
  assert.ok(next > decision.id);
  // Removed photos are listed again. A file whose message was lost waits a week. One in use is not listed.
  assert.deepEqual(await one(`select public_id as id, next_try_at > now() + interval '6 days' as later from photo_deletions order by 1`), [
    { id: "account", later: false }, { id: "after-backup", later: true }, { id: "deleted", later: false },
    { id: "guest", later: false }, { id: "leftover", later: false },
  ]);
  // The list survives, so a second restore also works, and running it again changes nothing.
  assert.equal((await one(`select * from deletion_log`)).length, 4);
  const again = await reapplyDeletions(last, restored, { apply: true });
  assert.deepEqual(again, { ...Object.fromEntries(Object.keys(expected).map((key) => [key, 0])), chatsToCheck: [lost.id] });
});
