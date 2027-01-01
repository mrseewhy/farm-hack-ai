import { expect, test } from "@playwright/test";
import { Pool } from "pg";
import { sendSymptom, signUp, signUpAdmin, uniqueAdminEmail, uniqueEmail, chatNumber, publicId } from "./helpers";

test("growers see what kind of answer they got, and staff see its exact sources", async ({ page, browser }) => {
  test.skip(process.env.E2E_DISPOSABLE_DB !== "1", "Disposable local database required");
  const db = new Pool({ connectionString: process.env.DATABASE_URL });
  const problem = "Source test " + Date.now();
  await db.query(`insert into knowledge_articles
    (crop, problem, signs, distinguishing_questions, approved_actions, status, revision, source_publisher, source_title, source_url)
    values ('yam', $1, 'Signs', 'When?', 'Inspect', 'published', 4, 'Test publisher', 'Test guide', 'https://example.com')`, [problem]);

  await page.setViewportSize({ width: 320, height: 680 });
  await signUp(page, { email: uniqueEmail("sources") });
  await sendSymptom(page, "Yellow leaves near the stem");
  await expect(page.getByText("General AI advice. No crop guide was used.")).toBeVisible();
  await page.locator("textarea").fill("The yam leaves are yellow");
  await page.getByRole("button", { name: /send message/i }).click();
  await page.getByRole("group", { name: "Which plant is it?" }).getByRole("button", { name: "Yam", exact: true }).click();
  const label = page.getByText("No expert has checked those notes.");
  await expect(label).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  const id = await chatNumber(page);

  await db.query("update knowledge_articles set status = 'retired' where problem = $1", [problem]);
  const admin = await (await browser.newContext()).newPage();
  await signUpAdmin(admin, { email: uniqueAdminEmail() });
  await admin.goto(`/admin/review/${await publicId("conversations", id)}`);
  const record = admin.locator('[data-slot="card"]').filter({ hasText: "What informed this answer" });
  await expect(record).toContainText("e2e-test-model");
  await expect(record).toContainText("assessment-v");
  await expect(record.getByRole("listitem").filter({ hasText: problem })).toContainText("Revision 4 (now retired) · Source-backed, not expert-reviewed");

  // An answer saved before this feature shows what it has, and no more.
  await db.query("update assessments set details = null where conversation_id = $1", [id]);
  await db.query("delete from assessment_sources where assessment_id in (select id from assessments where conversation_id = $1)", [id]);
  await admin.reload();
  await expect(record).toContainText(problem);
  await expect(record).toContainText("saved before revisions were tracked");

  await admin.getByLabel("Decision").selectOption("approved");
  await admin.getByLabel("Notes").fill("Checked");
  await admin.getByRole("button", { name: /save review/i }).click();
  await expect(admin.getByText(/review saved/i)).toBeVisible();
  await page.reload();
  await expect(page.getByText("A Vunata team member checked this answer for safety.")).toBeVisible();
  await expect(label).toHaveCount(0);
  await admin.context().close();
  await db.end();
});
