import { expect, test } from "@playwright/test";
import { Pool } from "pg";
import { chatNumber, sendSymptom, signUp, signUpAdmin, uniqueAdminEmail, uniqueEmail } from "./helpers";

test("staff see a service problem, take it, choose who is on duty and see how long answers take", async ({ page, browser, request }) => {
  test.skip(process.env.E2E_DISPOSABLE_DB !== "1", "Disposable local database required");
  const db = new Pool({ connectionString: process.env.DATABASE_URL });
  const headers = { authorization: "Bearer local-e2e-cron" };
  const file = `e2e-stuck-${Date.now()}`;
  try {
    // An answer a person was waiting for is timed from Send to the screen.
    await signUp(page, { email: uniqueEmail("timing") });
    await sendSymptom(page, "Brown spots on lower leaves");
    const chat = await chatNumber(page);
    const timing = async () => (await db.query(`select visible_ms, visible_ms >= extract(epoch from answered_at - asked_at) * 1000 - 1000 as possible,
      (select count(*)::int from ai_events e where e.case_id = q.id) as attempts
      from question_metrics q join messages m on m.id = q.message_id where m.conversation_id = $1`, [chat])).rows;
    await expect.poll(timing).toEqual([{ visible_ms: expect.any(Number), possible: true, attempts: 1 }]);

    // A guest's page is replaced while they wait, and is timed too.
    const guest = await (await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": `2001:db8:31::${Date.now().toString(16).slice(-4)}` } })).newPage();
    await guest.goto("/chat");
    await guest.locator("textarea").fill("Yellow leaves on my maize plants");
    await guest.getByRole("button", { name: /send message/i }).click();
    await guest.getByRole("button", { name: "Maize", exact: true }).first().click().catch(() => {});
    await expect(guest.getByText("Suggested actions", { exact: true })).toBeVisible();
    await expect.poll(async () => (await db.query("select count(*)::int as n from question_metrics where channel = 'guest' and visible_ms is not null and asked_at > now() - interval '2 minutes'")).rows[0].n).toBeGreaterThan(0);
    await guest.context().close();

    await db.query("insert into photo_deletions (public_id, attempts, next_try_at, created_at) values ($1, 2, now() + interval '5 days', now() - interval '2 days')", [file]);
    expect((await request.get("/api/cron/health", { headers })).status()).toBe(200);
    expect((await request.get("/api/cron/retry-assessments", { headers })).status()).toBe(200);
    const status = await request.get("/api/status");
    expect([status.status(), await status.json()]).toEqual([200, { ok: true }]);
    await db.query("update scheduled_runs set started_at = now() - interval '4 hours' where job = 'retry'");
    expect((await request.get("/api/status")).status()).toBe(503);
    await db.query("update scheduled_runs set started_at = now() where job = 'retry'");

    const admin = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    const name = `Operator ${Date.now()}`;
    await signUpAdmin(admin, { email: uniqueAdminEmail(), name });
    await admin.goto("/admin/dashboard");
    const panel = admin.getByRole("region", { name: "Service alerts" });
    const problem = panel.getByRole("listitem").filter({ hasText: "photo file(s) could not be deleted" });
    await expect(problem).toContainText("Urgent");
    await expect(problem).toContainText("Nobody has taken this · Not sent to anyone");
    await problem.getByRole("button", { name: "I’m on it" }).click();
    await expect(problem).toContainText(`${name} is on it`);
    await expect(problem.getByRole("button")).toHaveCount(0);

    await panel.getByText(/^Service alerts go to/).click();
    await panel.getByLabel("Operator").selectOption({ label: name });
    await panel.getByLabel("Alert backup").selectOption({ label: name });
    await panel.getByRole("button", { name: "Save" }).click();
    await expect(panel.getByRole("alert")).toHaveText("Choose two different people.");
    await panel.getByLabel("Alert backup").selectOption("");
    await panel.getByRole("button", { name: "Save" }).click();
    await expect(panel.getByText(`Service alerts go to ${name}`)).toBeVisible();
    await expect(admin.getByText("From Send to an answer on screen")).toBeVisible();
    await expect(admin.getByText(/hourly job ran in the last hour/)).toBeVisible();
    expect(await admin.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

    // Fixed. The next check closes it.
    await db.query("delete from photo_deletions where public_id = $1", [file]);
    await request.get("/api/cron/health", { headers });
    await admin.reload();
    await expect(problem).toHaveCount(0);
    await admin.context().close();
  } finally {
    await db.query("delete from photo_deletions where public_id = $1", [file]);
    await db.query("delete from service_operators");
    await db.end();
  }
});
