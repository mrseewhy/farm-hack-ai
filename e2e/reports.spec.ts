import { expect, test, type Page } from "@playwright/test";
import { Pool } from "pg";
import { chatCleanup, answerCrop, sendSymptom, signUp, signUpAdmin, uniqueAdminEmail, uniqueEmail, testIp, chatNumber, reference, publicId } from "./helpers";

test.skip(process.env.E2E_DISPOSABLE_DB !== "1", "Disposable local database required");
const db = new Pool({ connectionString: process.env.DATABASE_URL });
let cleanUp: () => Promise<unknown>;
test.beforeAll(async () => { cleanUp = await chatCleanup(db); });
test.afterAll(async () => { await cleanUp(); await db.end(); });

const answerOf = async (where: string, value: unknown) => (await db.query(
  `select a.id, a.conversation_id, a.assistant_message_id reply from assessments a
   join messages m on m.id = a.message_id where ${where} order by a.id desc limit 1`, [value])).rows[0];
const reports = async (id: number) => (await db.query(
  "select source, reason, details from answer_reports where assessment_id = $1 order by id", [id])).rows;

async function askAsGuest(page: Page, question: string) {
  const ip = testIp();
  await page.setExtraHTTPHeaders({ "x-forwarded-for": ip });
  await page.goto("/chat");
  await page.locator("textarea").fill(question);
  await page.getByRole("button", { name: /send message/i }).click();
  await answerCrop(page, "Maize");
  await expect(page.getByText(/observed signs/i)).toBeVisible();
  return answerOf("m.content = $1", question);
}

test("a guest reports an answer by keyboard, and nobody can report another person's", async ({ page, browser }) => {
  await page.setViewportSize({ width: 320, height: 680 });
  const mine = await askAsGuest(page, "Maize leaves pale " + Date.now());
  const other = await (await browser.newContext()).newPage();
  const theirs = await askAsGuest(other, "Maize leaves torn " + Date.now());

  // Send the id of the other guest's answer from this browser.
  const [ours, notOurs] = [await publicId("messages", mine.reply), await publicId("messages", theirs.reply)];
  await page.route("**/chat", async (route) => {
    const body = route.request().postData();
    if (route.request().method() !== "POST" || !body) return route.fallback();
    return route.fallback({ postData: body.replace(ours, notOurs) });
  });
  const open = page.getByRole("button", { name: "Report a concern" });
  await open.focus();
  await page.keyboard.press("Enter");
  await expect(open).toHaveAttribute("aria-expanded", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  const send = page.getByRole("button", { name: "Send report" });
  await send.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "Your report was not sent" })).toBeVisible();
  expect(await reports(theirs.id)).toEqual([]);

  // With no reason and no text, the real one saves once despite a double tap.
  await page.unroute("**/chat");
  await send.dblclick();
  const thanks = page.getByText("You reported this answer.");
  await expect(thanks).toBeFocused();
  expect(await reports(mine.id)).toEqual([{ source: "report", reason: null, details: "" }]);
  await page.reload();
  await expect(thanks).toBeVisible();
  await expect(open).toHaveCount(0);
  await other.context().close();
});

test("low-uncertainty and withdrawn answers can be reported, and staff see each concern", async ({ page, browser }) => {
  await signUp(page, { email: uniqueEmail("concern") });
  await sendSymptom(page, "Leaves are dropping early");
  const chat = await chatNumber(page);
  const answer = await answerOf("a.conversation_id = $1", chat);
  await db.query(`update assessments set structured_result =
    jsonb_set(structured_result::jsonb, '{uncertainty,level}', '"low"')::text where id = $1`, [answer.id]);

  const admin = await (await browser.newContext()).newPage();
  await signUpAdmin(admin, { email: uniqueAdminEmail() });
  const row = admin.getByRole("link", { name: new RegExp(`Conversation ${await reference(chat)} ·`) });
  await expect(admin.getByRole("heading", { name: "Review queue" })).toBeVisible();
  // One in ten low-uncertainty answers is sampled, so allow for that.
  if (answer.id % 10) await expect(row).toHaveCount(0);

  // "Did not help" reaches staff without any writing.
  await page.reload();
  await page.getByRole("button", { name: /was this advice helpful/i }).click();
  await page.getByRole("button", { name: "Did not help" }).click();
  await page.getByRole("button", { name: /submit feedback/i }).click();
  await expect(page.getByText(/thank you for your feedback/i)).toBeVisible();
  // Other open cases can fill the first page of the queue.
  for (let n = 1; n <= 20; n++) {
    await admin.goto(`/admin/dashboard?page=${n}`);
    await expect(admin.getByRole("heading", { name: "Review queue" })).toBeVisible();
    if (await row.count() || !(await admin.getByRole("link", { name: "Next", exact: true }).count())) break;
  }
  await expect(row).toContainText("Advice did not help");
  await expect(row).toContainText("High");
  await row.click();
  const concerns = admin.locator('[data-slot="card"]').filter({ hasText: "Concerns from the farmer" });
  await expect(concerns).toContainText("Said the advice did not help · New");
  await admin.getByLabel("Decision").selectOption("unsafe");
  await admin.getByLabel("Notes").fill("Withdrawn for the test");
  await admin.getByRole("button", { name: /save review/i }).click();
  await expect(admin.getByText(/review saved/i)).toBeVisible();
  await expect(concerns).not.toContainText("New");

  // The grower may already have acted on it, so it can still be reported.
  await page.reload();
  await expect(page.getByText(/advice has been withdrawn/i)).toBeVisible();
  await page.getByRole("button", { name: "Report a concern" }).click();
  await page.getByRole("radio", { name: "It could be harmful" }).check();
  await page.getByLabel(/anything else/i).fill("I already sprayed it.");
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByText("You reported this answer.")).toBeVisible();
  await expect(page.getByText(/advice has been withdrawn/i)).toBeVisible();

  await admin.goto("/admin/dashboard");
  await expect(row).toContainText("Unsafe");
  await expect(row).toContainText("Urgent");
  await row.click();
  await expect(concerns.getByRole("listitem").filter({ hasText: "It could be harmful · New" })).toContainText("I already sprayed it.");
  await admin.context().close();
});
