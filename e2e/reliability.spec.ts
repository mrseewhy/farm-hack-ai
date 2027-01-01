import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { access, mkdir, rename, rmdir } from "node:fs/promises";
import { signUp, uniqueEmail, sendSymptom, signUpAdmin, uniqueAdminEmail, chatNumber } from "./helpers";

const local = ["localhost", "127.0.0.1", "[::1]"];
test.skip(
  process.env.E2E_DISPOSABLE_DB !== "1" ||
    !local.includes(new URL(process.env.DATABASE_URL ?? "http://invalid").hostname) ||
    Boolean(process.env.E2E_BASE_URL),
  "Worker tests require a disposable local database and local server"
);

const db = new Pool({ connectionString: process.env.DATABASE_URL });
test.afterAll(async () => {
  await db.end();
});

test("an interrupted job recovers, later turns stay out of retries, and daily health covers recent events", async ({
  page,
  request,
}) => {
  await signUp(page, { email: uniqueEmail("worker") });
  await page.locator("textarea").fill("e2e-force-provider-failure");
  await page.getByRole("button", { name: /send message/i }).click();
  await expect(page.getByRole("button", { name: /retry analysis/i })).toBeVisible();
  const id = await chatNumber(page);
  const job = (
    await db.query("select * from assessment_jobs where conversation_id=$1", [id])
  ).rows[0];
  const headers = { authorization: "Bearer local-e2e-cron" };
  const health = async () => {
    const response = await request.get("/api/cron/health", { headers });
    expect(response.status()).toBe(200);
    return response.json();
  };
  const event = (
    await db.query("select * from ai_events where conversation_id=$1", [id])
  ).rows[0];
  expect(event.fallback_attempts).toBe(1);
  expect(event.failure_kind).toBe("provider");
  await db.query(
    "update assessment_jobs set status='running', attempts=1, updated_at=(now() at time zone 'UTC') - interval '6 minutes' where id=$1",
    [job.id]
  );
  await db.query("update messages set content='Older request' where id=$1", [
    job.message_id,
  ]);
  // Simulate the same elapsed time on the per-prompt retry cooldown.
  await db.query(
    "update assessment_usage set attempted_at=now() - interval '6 minutes' where message_id=$1",
    [job.message_id]
  );
  // The marker in a newer turn would break this retry if included in history.
  await db.query(
    "insert into messages (conversation_id,role,content) values ($1,'user','e2e-force-provider-failure')",
    [id]
  );
  const before = await health();
  expect(before.recent.errors).toBeGreaterThan(0);
  expect(before.snapshot.windowMinutes).toBe(1500);
  expect(before.snapshot.stalledJobs).toBeGreaterThan(0);
  await db.query(
    "update ai_events set created_at=(now() at time zone 'UTC') - interval '18 hours' where id=$1",
    [event.id]
  );
  const after = await health();
  expect(after.snapshot.errors).toBeGreaterThan(after.recent.errors);
  const response = await request.get("/api/cron/retry-assessments", { headers });
  expect(response.status()).toBe(200);
  expect(
    (
      await db.query("select status, attempts from assessment_jobs where id=$1", [
        job.id,
      ])
    ).rows
  ).toEqual([{ status: "succeeded", attempts: 2 }]);
  await page.reload();
  await expect(page.getByText(/suggested actions/i)).toBeVisible();
  const usage = (
    await db.query("select * from assessment_usage where message_id=$1", [
      job.message_id,
    ])
  ).rows;
  expect(usage).toHaveLength(1);
  expect(usage[0].lease_until).toBeNull();
  await db.query(
    "update conversations set updated_at=timestamp '2000-01-01' where id=$1",
    [id]
  );
  // A message from today keeps the chat, whatever its own date says.
  expect((await request.get("/api/cron/retention", { headers })).ok()).toBe(true);
  expect((await db.query("select 1 from conversations where id=$1", [id])).rowCount).toBe(1);
  await db.query("update messages set created_at=timestamp '2000-01-01' where conversation_id=$1", [id]);
  expect((await request.get("/api/cron/retention", { headers })).ok()).toBe(true);
  expect(
    (await db.query("select id from conversations where id=$1", [id])).rowCount
  ).toBe(0);
  expect(
    (
      await db.query("select * from assessment_usage where message_id=$1", [
        job.message_id,
      ])
    ).rowCount
  ).toBe(1);
});

test("a chat is gone at once, and a photo file that will not delete is tried again until it does", async ({ page, request }) => {
  await signUp(page, { email: uniqueEmail("delete") });
  await page.locator("input[type=file]").setInputFiles("e2e/fixtures/leaf.png");
  await sendSymptom(page, "Yellow leaves");
  const id = await chatNumber(page);
  const { rows: [{ photo, key }] } = await db.query(
    "select i.public_id photo, i.cloudinary_public_id key from message_images i join messages m on m.id = i.message_id where m.conversation_id = $1", [id]);
  expect(key).toMatch(/^e2e\/[a-f0-9-]+\.jpg$/);
  const waiting = async () => (await db.query("select attempts from photo_deletions where public_id = $1", [key])).rows;
  // A photo in use is not on the list.
  expect(await waiting()).toEqual([]);
  const file = key.replace("e2e/", ".e2e-uploads/");
  page.on("dialog", (dialog) => dialog.accept());
  // A folder in its place cannot be deleted as a file.
  await rename(file, file + ".backup");
  await mkdir(file);
  try {
    await page.getByRole("button", { name: /delete conversation/i }).click();
    await expect(page).toHaveURL(/\/chat$/);
    expect((await db.query("select 1 from conversations where id = $1", [id])).rowCount).toBe(0);
    expect((await page.request.get(`/api/photos/${photo}`)).status()).toBe(404);
    await expect.poll(waiting).toEqual([{ attempts: 1 }]);
  } finally {
    await rmdir(file);
    await rename(file + ".backup", file);
  }
  // Not before its time. Then the hourly job finishes it.
  const hourly = async () => (await (await request.get("/api/cron/retry-assessments", { headers: { authorization: "Bearer local-e2e-cron" } })).json()).photos;
  await hourly();
  expect(await waiting()).toEqual([{ attempts: 1 }]);
  await db.query("update photo_deletions set next_try_at = now() where public_id = $1", [key]);
  expect((await hourly()).removed).toBeGreaterThan(0);
  expect(await waiting()).toEqual([]);
  await expect(access(file)).rejects.toThrow();
});

test("removing an account also deletes its photo files from storage", async ({ page, browser }) => {
  const email = uniqueEmail("leaver");
  await signUp(page, { email });
  await page.locator("input[type=file]").setInputFiles("e2e/fixtures/leaf.png");
  await sendSymptom(page, "Yellow leaves");
  const { rows: [{ owner, key }] } = await db.query(`select c.user_id "owner", i.cloudinary_public_id key from message_images i
    join messages m on m.id = i.message_id join conversations c on c.id = m.conversation_id where c.id = $1`, [await chatNumber(page)]);
  const file = key.replace("e2e/", ".e2e-uploads/");
  await access(file);
  const admin = await (await browser.newContext()).newPage();
  await signUpAdmin(admin, { email: uniqueAdminEmail() });
  await admin.goto(`/admin/farmers?q=${encodeURIComponent(email)}`);
  await admin.locator("main li").filter({ hasText: email }).getByRole("button", { name: "Delete" }).click();
  await admin.getByRole("dialog").getByLabel("Type the account email").fill(email);
  await admin.getByRole("dialog").getByRole("button", { name: "Delete account" }).click();
  await expect(admin.locator("main li").filter({ hasText: email })).toHaveCount(0);
  expect((await db.query("select 1 from conversations where user_id = $1", [owner])).rowCount).toBe(0);
  await expect.poll(async () => (await db.query("select 1 from photo_deletions where public_id = $1", [key])).rowCount).toBe(0);
  await expect(access(file)).rejects.toThrow();
  await admin.context().close();
});

test("concurrent submissions share one final account slot even across chat deletion", async ({
  page,
}) => {
  const email = uniqueEmail("quota");
  await signUp(page, { email });
  const second = await page.context().newPage();
  await second.goto("/chat");
  const userId = (await db.query('select id from "user" where email=$1', [email]))
    .rows[0].id;
  await db.query(
    `
    insert into assessment_usage(user_id, message_id)
    select $1, -nextval('messages_id_seq') from generate_series(1,19)
  `,
    [userId]
  );
  const send = async (tab: typeof page, text: string) => {
    await tab.locator("textarea").fill(text);
    await tab.getByRole("button", { name: /send message/i }).click();
    await expect(
      tab.getByText(/suggested actions|daily assessment limit/i).first()
    ).toBeVisible();
  };
  await Promise.all([send(page, "Yellow leaves"), send(second, "Brown spots")]);
  const count = async () =>
    (
      await db.query(
        "select count(*)::int n from assessment_usage where user_id=$1",
        [userId]
      )
    ).rows[0].n;
  expect(await count()).toBe(20);
  const saved = await db.query(
    "select a.id from assessments a join conversations c on c.id=a.conversation_id where c.user_id=$1",
    [userId]
  );
  expect(saved.rowCount).toBe(1);
  const submitted = await db.query(
    "select m.id from messages m join conversations c on c.id=m.conversation_id where c.user_id=$1 and m.role='user'",
    [userId]
  );
  expect(submitted.rowCount).toBe(1);
  await db.query("delete from conversations where user_id=$1", [userId]);
  expect(await count()).toBe(20);
  await second.close();
});

test("a rejected first upload rolls back the empty chat and keeps the attachment", async ({ page }) => {
  const email = uniqueEmail("failed-upload");
  await signUp(page, { email });
  await page.route("**/chat/**", async (route) => {
    if (route.request().headers()["content-type"]?.startsWith("multipart/form-data")) {
      await route.fulfill({status: 413, body: "Payload too large"});
    } else {
      await route.continue();
    }
  });
  await page.locator("input[type=file]").setInputFiles("e2e/fixtures/leaf.png");
  await page.getByRole("button", { name: /send message/i }).click();
  await expect(page.getByText(/could not send your message/i)).toBeVisible();
  await expect(page.getByText("leaf.png")).toBeVisible();
  await expect(page).toHaveURL(/\/chat$/);
  expect((await db.query(
    'select c.id from conversations c join "user" u on u.id=c.user_id where u.email=$1',
    [email]
  )).rowCount).toBe(0);
  await page.unrouteAll();
  await page.getByRole("button", { name: /send message/i }).click();
  await expect(page.getByText(/test crop photo was attached/i)).toBeVisible();
});

test("a safety block saves one referral and no retry job", async ({ page }) => {
  await signUp(page, { email: uniqueEmail("referral") });
  await page.locator("textarea").fill("e2e-force-safety-block");
  await page.getByRole("button", { name: /send message/i }).click();
  const referral = page.getByText(/couldn’t safely provide guidance/i);
  await expect(referral).toBeVisible();
  await page.reload();
  await expect(referral).toBeVisible();
  await expect(page.getByRole("button", { name: /retry analysis/i })).toHaveCount(0);
  const id = await chatNumber(page);
  const { rows } = await db.query(
    `SELECT outcome, failure_kind, fallback_attempts, safety_flag_count,
       (SELECT count(*)::int FROM assessment_jobs WHERE conversation_id=$1 AND status <> 'succeeded') jobs,
       (SELECT count(*)::int FROM assessments WHERE conversation_id=$1) replies
     FROM ai_events WHERE conversation_id=$1`, [id]
  );
  expect(rows).toEqual([{
    outcome: "fallback", failure_kind: "safety", fallback_attempts: 1,
    safety_flag_count: 1, jobs: 0, replies: 1,
  }]);
});
