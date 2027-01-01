import { expect, test, type Page } from "@playwright/test";
import { Pool } from "pg";
import { chatCleanup, answerCrop, signUpAdmin, uniqueAdminEmail, testIp, reference } from "./helpers";

test.skip(process.env.E2E_DISPOSABLE_DB !== "1", "Disposable local database required");
const db = new Pool({ connectionString: process.env.DATABASE_URL });
let cleanUp: () => Promise<unknown>;
test.beforeAll(async () => { cleanUp = await chatCleanup(db); });
test.afterAll(async () => { await cleanUp(); await db.end(); });

const day = (ahead: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(Date.now() + ahead * 86_400_000);
const fits = async (page: Page, width: number) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

test("a guest's report is followed through contact, a visit and closure", async ({ page, browser }) => {
  await page.setViewportSize({ width: 320, height: 680 });
  await page.setExtraHTTPHeaders({ "x-forwarded-for": testIp() });
  const question = "Maize leaves look burned " + Date.now();
  await page.goto("/chat");
  await page.locator("textarea").fill(question);
  await page.getByRole("button", { name: /send message/i }).click();
  await answerCrop(page, "Maize");
  await expect(page.getByText(/observed signs/i)).toBeVisible();
  const ask = page.getByRole("button", { name: "Ask us to contact you" });
  await expect(ask).toHaveCount(0);

  await page.getByRole("button", { name: "Report a concern" }).click();
  await page.getByRole("radio", { name: "It could be harmful" }).check();
  await page.getByRole("button", { name: "Send report" }).click();
  await ask.click();
  await page.getByRole("radio", { name: "WhatsApp" }).check();
  await page.getByLabel("Your phone number").fill("12");
  const agree = page.getByRole("button", { name: "I agree, contact me" });
  await agree.click();
  await expect(page.getByRole("alert").filter({ hasText: "Your number was not saved" })).toBeVisible();
  await page.getByLabel("Your phone number").fill("0800 000 1234");
  await fits(page, 320);
  await agree.click();
  const agreed = page.getByText("You agreed that we may contact you.");
  await expect(agreed).toBeFocused();
  await expect(agreed).toContainText("WhatsApp · …1234");

  const { rows: [{ conversation_id: chat }] } = await db.query(
    "select conversation_id from messages where content = $1", [question]);
  const staff = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await signUpAdmin(staff, { email: uniqueAdminEmail(), name: `Efe ${Date.now()}` });
  const row = staff.getByRole("link", { name: new RegExp(`Conversation ${await reference(chat)} ·`) });
  await row.click();
  await staff.getByLabel("Decision").selectOption("unsafe");
  await staff.getByLabel("Correction for the farmer").fill("Rinse the leaves with clean water.");
  await staff.getByLabel("Private notes").fill("Staff only words");
  await staff.getByRole("button", { name: "Save review" }).click();
  await expect(staff.getByText("Review saved.")).toBeVisible();
  const card = staff.locator('[data-slot="card"]').filter({ hasText: "Agreed to contact" });
  await expect(card).toContainText("WhatsApp: 08000001234");
  await expect(card).toContainText("Not opened in the chat yet");

  // The call fails. The case stays in the queue, held by whoever tried.
  await staff.getByLabel("Contact", { exact: true }).selectOption("failed");
  await staff.getByLabel("Next check").fill(day(2));
  await staff.getByLabel("What happened").fill("No answer");
  await staff.getByRole("button", { name: "Save follow-up" }).click();
  await expect(staff.getByText("Follow-up saved.")).toBeVisible();
  await expect(card).toContainText("Could not reach the farmer");
  await fits(staff, 390);
  await staff.goto("/admin/dashboard?queue=mine");
  await expect(row).toContainText("Farmer has not confirmed the withdrawal");

  // The guest comes back, reads the correction and confirms it.
  await page.reload();
  await expect(page.getByText("Rinse the leaves with clean water.")).toBeVisible();
  await page.getByRole("button", { name: "I have read this" }).click();
  const read = page.getByText("You confirmed that you read this.");
  await expect(read).toBeVisible();
  await fits(page, 320);
  await page.reload();
  await expect(read).toBeVisible();
  expect(await page.content()).not.toMatch(/08000001234|Staff only words|No answer/);

  await row.click();
  await expect(card).toContainText("Farmer confirmed reading it");
  await staff.getByRole("checkbox", { name: /close this case/i }).check();
  await staff.getByLabel("What happened").fill("Visited, plants recovering");
  await staff.getByRole("button", { name: "Close case" }).click();
  await expect(staff.getByRole("alert").filter({ hasText: "Say whether a visit was needed" })).toBeVisible();
  await staff.getByLabel("Field visit").selectOption("done");
  await staff.getByRole("button", { name: "Close case" }).click();
  await expect(card).toContainText("Closed · No contact");
  await expect(card).toContainText("The number was deleted.");
  await expect(card).not.toContainText("08000001234");
  await staff.goto("/admin/dashboard");
  await expect(staff.getByRole("heading", { name: "Review queue" })).toBeVisible();
  await expect(row).toHaveCount(0);

  // The correction stays. A number given later can be deleted by the guest.
  await page.reload();
  await expect(page.getByText("Rinse the leaves with clean water.")).toBeVisible();
  await ask.click();
  await page.getByLabel("Your phone number").fill("0800 000 1234");
  await agree.click();
  await page.getByRole("button", { name: "Stop and delete my number" }).click();
  await expect(page.getByText("We deleted your number and will not contact you.")).toBeFocused();
  const { rows } = await db.query(`select p.contact from contact_permissions p join assessments a on a.id = p.assessment_id
    where a.conversation_id = $1`, [chat]);
  expect(rows).toEqual([{ contact: null }]);
  await staff.context().close();
});
