import { expect, test } from "@playwright/test";
import { Pool } from "pg";
import { chatCleanup, sendSymptom, signUp, signUpAdmin, uniqueAdminEmail, uniqueEmail, chatNumber, reference } from "./helpers";

test("an urgent case is assigned, and once overdue it reaches the backup", async ({ page, browser, request }) => {
  test.skip(process.env.E2E_DISPOSABLE_DB !== "1", "Disposable local database required");
  const db = new Pool({ connectionString: process.env.DATABASE_URL });
  const clean = await chatCleanup(db);
  await signUp(page, { email: uniqueEmail("triage") });
  await sendSymptom(page, "Brown marks are spreading to the next row");
  const chat = await chatNumber(page);
  await page.getByRole("button", { name: "Report a concern" }).click();
  await page.getByRole("radio", { name: "My crop got worse" }).check();
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByText("You reported this answer.")).toBeVisible();

  // Older than any other open case, so it is on the first page of the queue.
  await db.query("update assessments set created_at = created_at - interval '45 minutes' where conversation_id = $1", [chat]);

  const stamp = Date.now();
  const names = [`Reviewer ${stamp}`, `Backup ${stamp}`];
  const [reviewer, backup] = await Promise.all(names.map(async (name) => {
    const tab = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await signUpAdmin(tab, { email: uniqueAdminEmail(), name });
    return tab;
  }));
  const called = await reference(chat);
  const caseIn = (tab: typeof page) => tab.getByRole("link", { name: new RegExp(`Conversation ${called} ·`) });

  await reviewer.reload();
  await expect(caseIn(reviewer)).toContainText("Urgent");
  await expect(caseIn(reviewer)).toContainText("Farmer says it is spreading");
  await expect(caseIn(reviewer)).toContainText("Farmer says the crop got worse");
  await expect(caseIn(reviewer)).toContainText(/Due in 2[34] hours/);
  await expect(caseIn(reviewer)).toContainText("Unassigned");
  expect(await reviewer.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  // Both open the case. The second to save is told, not silently overruled.
  await caseIn(reviewer).click();
  await backup.reload();
  await caseIn(backup).click();
  await reviewer.getByLabel("Reviewer").selectOption({ label: `${names[0]} (you)` });
  await reviewer.getByLabel("Backup").selectOption({ label: names[1] });
  await reviewer.getByRole("button", { name: "Save assignment" }).click();
  await expect(reviewer.getByText("Assignment saved.")).toBeVisible();
  await backup.getByLabel("Reviewer").selectOption({ label: `${names[1]} (you)` });
  await backup.getByRole("button", { name: "Save assignment" }).click();
  await expect(backup.getByRole("alert").filter({ hasText: "Someone else changed this assignment" })).toBeVisible();
  await expect(backup.getByText(`${names[0]}, with ${names[1]} as backup`)).toBeVisible();

  const openMine = async (tab: typeof page) => {
    await tab.goto("/admin/dashboard?queue=mine");
    await expect(tab.getByRole("link", { name: "Mine", exact: true })).toHaveAttribute("aria-current", "page");
  };
  await openMine(reviewer);
  await expect(caseIn(reviewer)).toBeVisible();
  await openMine(backup);
  await expect(backup.getByText("Nothing assigned to you")).toBeVisible();

  // Two days later nobody has decided.
  await db.query("update assessments set created_at = created_at - interval '2 days' where conversation_id = $1", [chat]);
  await openMine(backup);
  await expect(caseIn(backup)).toContainText("Overdue by");
  await expect(caseIn(backup)).toContainText(`Backup ${names[1]}`);
  await expect(backup.getByText(/^\d+ overdue$/)).toBeVisible();
  const health = await (await request.get("/api/cron/health", { headers: { authorization: "Bearer local-e2e-cron" } })).json();
  expect(health.snapshot.overdueReviews.urgent).toBeGreaterThan(0);
  expect(JSON.stringify(health)).not.toContain(names[0]);

  await Promise.all([reviewer.context().close(), backup.context().close()]);
  await clean();
  await db.end();
});
