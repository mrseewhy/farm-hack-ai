// Database checks for photo access and for making older photos private.
// Commits rows, deletes them, and refuses any database not on this computer.
import test from "node:test";
import assert from "node:assert/strict";
import { Writable } from "node:stream";
import { v2 as cloudinary } from "cloudinary";
import sharp from "sharp";

const url = process.env.DATABASE_URL;
const local = url && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
const skip = process.env.RUN_DB_INTEGRATION !== "1" ? "set RUN_DB_INTEGRATION=1 to run"
  : !local ? "needs a disposable local database" : false;
// GitHub runs these with E2E_MODE on, which would use a local folder instead.
delete process.env.E2E_MODE;

test("photo access and older photos", { skip }, async (t) => {
  const [{ db }, { pool }, { findPhoto }, { openPhotoCount, securePhotos }, { sql }] = await Promise.all([
    import("@/lib/data/dal/db"), import("@/lib/auth"), import("@/lib/data/photo-access"), import("@/lib/data/secure-photos"), import("drizzle-orm"),
  ]);
  const run = `photos-${process.pid}-${Date.now()}`;
  const one = async (query) => (await db.execute(query)).rows[0];
  t.after(async () => {
    await db.execute(sql`delete from conversations where user_id like ${run + "%"}`);
    await db.execute(sql`delete from "user" where id like ${run + "%"}`);
    await pool.end();
  });
  const chat = async (owner) => (await one(sql`insert into conversations (user_id, title, language) values (${owner}, 'T', 'English') returning id`)).id;
  const message = async (id) => (await one(sql`insert into messages (conversation_id, role, content, language) values (${id}, 'user', 'Q', 'English') returning id`)).id;
  const photo = async (id, file, open = null) =>
    (await one(sql`insert into message_images (message_id, cloudinary_public_id, secure_url) values (${id}, ${file}, ${open}) returning id`)).id;

  await t.test("a reviewer opens photos only up to their assigned answer", async () => {
    const [farmer, expert] = [`${run}-farmer`, `${run}-expert`];
    await db.execute(sql`insert into "user" (id, name, email, "emailVerified", role, banned, "createdAt", "updatedAt")
      values (${expert}, 'E', ${expert + "@e2e.test"}, true, 'reviewer', false, now(), now())`);
    const id = await chat(farmer);
    const [first, second] = [await message(id), await message(id)];
    const [mine, later] = [await photo(first, "f/first"), await photo(second, "f/second")];
    const { id: answer } = await one(sql`insert into assessments (conversation_id, message_id, structured_result, model)
      values (${id}, ${first}, '{"uncertainty":{"level":"high"}}', 'm') returning id`);
    const user = { id: expert, role: "reviewer", twoFactorEnabled: true };
    const sees = async (viewer) => [Boolean(await findPhoto(viewer, mine)), Boolean(await findPhoto(viewer, later))];

    assert.deepEqual(await sees({ user }), [false, false]);
    await db.execute(sql`insert into review_assignments (assessment_id, assignee_id, assigned_by) values (${answer}, ${expert}, 'x')`);
    assert.deepEqual(await sees({ user }), [true, false]);
    assert.deepEqual(await sees({ user: { ...user, twoFactorEnabled: false } }), [false, false]);
    assert.deepEqual(await sees({ user: { id: "x", role: "manager", twoFactorEnabled: true } }), [true, true]);
    assert.deepEqual(await sees({ user: { id: "x", role: "manager" } }), [false, false]);
    assert.deepEqual(await sees({ user: { id: farmer, role: "farmer" } }), [true, true]);
    assert.deepEqual(await sees({ user: { id: "x", role: "farmer" } }), [false, false]);
    assert.deepEqual(await sees({ user: { id: "x", role: "unknown" } }), [false, false]);
    assert.deepEqual(await sees({}), [false, false]);
    assert.deepEqual(await sees({ guest: { owner: farmer, id } }), [true, true]);
    assert.deepEqual(await sees({ guest: { owner: farmer, id: id + 1 } }), [false, false]);
    // A signed-in person never falls back to a guest receipt.
    assert.deepEqual(await sees({ user: { id: "x", role: "farmer" }, guest: { owner: farmer, id } }), [false, false]);
    await db.execute(sql`insert into safety_reviews (assessment_id, admin_id, decision, notes) values (${answer}, ${expert}, 'approved', 'n')`);
    assert.deepEqual(await sees({ user }), [false, false]);
  });

  await t.test("older photos become private and clean, and a failure loses nothing", async (t) => {
    const original = await sharp({ create: { width: 300, height: 200, channels: 3, background: "#2a7" } }).jpeg()
      .withExif({ IFD0: { Make: "SECRET-PHONE" } }).toBuffer();
    const files = new Map(["old/a", "old/b", "old/gone"].map((name) => [`upload:${name}`, original]));
    let made = 0;
    let onUpload = async () => {};
    let refuse = "";
    t.mock.method(globalThis, "fetch", async (address) => {
      const body = files.get(`upload:${String(address).replace("https://open.test/", "")}`);
      return body ? new Response(body) : new Response(null, { status: 404 });
    });
    t.mock.method(cloudinary.uploader, "upload_stream", ({ type }, done) => {
      const parts = [];
      return new Writable({
        write(chunk, _encoding, next) { parts.push(chunk); next(); },
        final(next) {
          next();
          const name = `new/${++made}`;
          files.set(`${type}:${name}`, Buffer.concat(parts));
          onUpload().then(() => done(undefined, { public_id: name }));
        },
      });
    });
    t.mock.method(cloudinary.uploader, "destroy", async (name, { type }) =>
      ({ result: name === refuse && type === "upload" ? "error" : files.delete(`${type}:${name}`) ? "ok" : "not found" }));

    const at = await message(await chat(`${run}-old`));
    const add = (name) => photo(at, name, `https://open.test/${name}`);
    const row = (id) => one(sql`select cloudinary_public_id as file, secure_url as open from message_images where id = ${id}`);
    const [a, b, missing] = [await add("old/a"), await add("old/b"), await add("old/missing")];
    const start = await openPhotoCount();
    refuse = "old/b";
    const { secured, failed } = await securePhotos();
    assert.deepEqual([secured, failed], [1, [b, missing]]);
    assert.equal(await openPhotoCount(), start - 1);
    const moved = await row(a);
    assert.equal(moved.open, null);
    assert.equal(files.get(`authenticated:${moved.file}`).includes("SECRET-PHONE"), false);
    assert.equal(files.has("upload:old/a"), false);
    // The one whose open copy would not delete is unchanged, with no spare copy left.
    assert.deepEqual(await row(b), { file: "old/b", open: "https://open.test/old/b" });
    assert.equal([...files.keys()].filter((name) => name.startsWith("authenticated:")).length, 1);

    // Run again: the rest is finished, and a photo deleted meanwhile leaves nothing.
    refuse = "";
    await db.execute(sql`delete from message_images where id = ${missing}`);
    const gone = await add("old/gone");
    onUpload = async () => { if (made === 4) await db.execute(sql`delete from message_images where id = ${gone}`); };
    assert.deepEqual(await securePhotos(), { secured: 1, failed: [] });
    assert.equal((await row(b)).open, null);
    assert.equal([...files.keys()].filter((name) => name.startsWith("authenticated:")).length, 2);
    assert.deepEqual(await securePhotos(), { secured: 0, failed: [] });
  });
});
