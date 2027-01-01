import { expect, test } from "@playwright/test";
import { Pool } from "pg";
import { chatCleanup, chatNumber, publicId, reference, reviewLink, sendSymptom, signUp, signUpAdmin, uniqueAdminEmail, uniqueEmail } from "./helpers";

test("a farmer says an answer was useful, and days later that the crop got worse", async ({ page, browser }) => {
  test.skip(process.env.E2E_DISPOSABLE_DB !== "1", "Disposable local database required");
  const db = new Pool({ connectionString: process.env.DATABASE_URL });
  const clean = await chatCleanup(db);
  try {
    await signUp(page, { email: uniqueEmail("outcome") });
    await sendSymptom(page, "Holes in the leaves");
    const chat = await chatNumber(page);
    await page.getByRole("button", { name: /was this advice helpful/i }).click();
    await page.getByRole("button", { name: "Helped", exact: true }).click();
    await page.getByRole("button", { name: /submit feedback/i }).click();
    await expect(page.getByText("Thank you for your feedback.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "How is your crop now?" })).toHaveCount(0);

    // Three days later a new visit asks about the crop and opens the exact answer.
    await db.query("update assessments set created_at = created_at - interval '3 days' where conversation_id = $1", [chat]);
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/chat");
    await page.getByRole("button", { name: "Share an update" }).click();
    const { rows: [{ id: reply }] } = await db.query("select m.public_id as id from messages m join assessments a on a.assistant_message_id = m.id where a.conversation_id = $1", [chat]);
    await expect(page).toHaveURL(`/chat/${await publicId("conversations", chat)}#check-${reply}`);
    const form = page.getByRole("region", { name: "How is your crop now?" });
    await expect(form).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await form.getByRole("radio", { name: "I have not tried anything" }).check();
    await form.getByRole("button", { name: "Submit feedback" }).click();
    await expect(form.getByRole("alert")).toHaveText("Choose one answer for each question.");
    await form.getByRole("radio", { name: "Worse" }).check();
    await form.getByRole("group", { name: /adviser visit/ }).getByRole("radio", { name: "Not sure" }).check();
    await form.getByLabel("Anything you want to tell us? (optional)").fill("More holes now");
    await form.getByRole("button", { name: "Submit feedback" }).click();
    await expect(page.getByText(/Your crop got worse, so our team will look/)).toBeFocused();
    await page.reload();
    await expect(page.getByText("Thank you. We saved how your crop is doing.")).toBeVisible();

    // The two answers are kept apart, and useful advice is not read as a healthy crop.
    expect((await db.query(`select f.helpful, k.action, k.change, k.visit, q.helpful as total_helpful, q.change as total_change
      from assessments a join follow_ups f on f.message_id = a.assistant_message_id join crop_checks k on k.assessment_id = a.id
      join question_metrics q on q.message_id = a.message_id where a.conversation_id = $1`, [chat])).rows)
      .toEqual([{ helpful: "yes", action: "none", change: "worse", visit: "unknown", total_helpful: "yes", total_change: "worse" }]);

    const admin = await (await browser.newContext()).newPage();
    await signUpAdmin(admin, { email: uniqueAdminEmail() });
    await admin.goto("/admin/dashboard");
    await expect(admin.getByRole("link", { name: new RegExp(`Conversation ${await reference(chat)} ·`) })).toContainText("Farmer says the crop got worse");
    await admin.goto(await reviewLink((await db.query("select id from assessments where conversation_id = $1", [chat])).rows[0].id));
    const card = admin.locator('[data-slot="card"]').filter({ hasText: "How the crop did" });
    await expect(card).toContainText("Has not tried anything");
    await expect(card).toContainText("More holes now");
    await expect(admin.getByText("The advice helped")).toBeVisible();
    await expect(admin.getByText("Later said the crop got worse · New")).toBeVisible();
    await admin.context().close();
  } finally {
    await clean();
    await db.end();
  }
});
