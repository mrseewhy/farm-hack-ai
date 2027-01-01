import { expect, test, type Page } from "@playwright/test";
import { Pool } from "pg";
import { chatCleanup, answerCrop, invite, join, sendSymptom, setUpSecondStep, signUp, signUpAdmin, taggedPhoto, uniqueAdminEmail, uniqueEmail, testIp, chatNumber, reference } from "./helpers";

test.skip(process.env.E2E_DISPOSABLE_DB !== "1", "Disposable local database required");
const db = new Pool({ connectionString: process.env.DATABASE_URL });
// A pause left behind would stop every later test.
test.afterEach(() => db.query("update answer_pauses set resumed_at = now(), resumed_by = 'test', resume_note = 'test' where resumed_at is null"));
let cleanUp: () => Promise<unknown>;
test.beforeAll(async () => { cleanUp = await chatCleanup(db); });
test.afterAll(async () => { await cleanUp(); await db.end(); });

const notice = (page: Page) => page.getByRole("status").filter({ hasText: "Vunata has paused new answers" });
const fits = async (page: Page, width: number) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

test("a manager pauses answers, farmers keep their drafts, and only an administrator resumes", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const fresh = async () => (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const followUp = `The spots are spreading ${Date.now()}`;
  const [admin, manager, guest] = [await fresh(), await fresh(), await fresh()];
  const managerEmail = uniqueEmail("pause-manager"), password = "Manager-own-password";
  await signUpAdmin(admin, { email: uniqueAdminEmail() });
  await admin.goto("/admin/admins");
  await join(manager, await invite(admin, "Musa Pause", managerEmail, "manager"), password);
  await setUpSecondStep(manager, managerEmail, password);

  // A farmer has a saved answer, and another question typed with a photo.
  await signUp(page, { email: uniqueEmail("pause-farmer") });
  await sendSymptom(page, "Yellow leaves on my tomato", "Tomato");
  const chat = page.url();
  await page.getByPlaceholder("Ask a follow-up question").fill(followUp);
  await page.locator("input[type=file]").setInputFiles(await taggedPhoto());

  await manager.getByText("Pause AI answers").click();
  await manager.getByLabel("Why are you pausing?").fill("An answer named kerosene");
  await fits(manager, 390);
  await manager.getByRole("button", { name: "Pause now" }).click();
  const banner = manager.getByRole("region", { name: "Answers paused" });
  await expect(banner).toContainText("An answer named kerosene");
  await expect(banner).toContainText("Musa Pause");
  await expect(banner).toContainText("Only an administrator can resume answers.");
  await expect(banner.getByRole("button")).toHaveCount(0);

  // The open page is refused by the server. Nothing is saved or lost.
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(notice(page)).toBeVisible();
  await expect(page.getByPlaceholder("Ask a follow-up question")).toHaveValue(followUp);
  await expect(page.getByText("secret-farm-location.jpg")).toBeVisible();
  const { rows: [{ n }] } = await db.query("select count(*)::int n from messages where content = $1", [followUp]);
  expect(n).toBe(0);
  // The saved answer can still be read and reported.
  await expect(page.getByText(/observed signs/i).first()).toBeVisible();
  await page.getByRole("button", { name: "Report a concern" }).click();
  await page.getByRole("radio", { name: "It could be harmful" }).check();
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByRole("button", { name: "Ask us to contact you" })).toBeVisible();

  // A guest sees it before typing, and keeps their one question.
  await guest.setExtraHTTPHeaders({ "x-forwarded-for": testIp() });
  await guest.setViewportSize({ width: 320, height: 680 });
  await guest.goto("/chat");
  await expect(notice(guest)).toBeVisible();
  await fits(guest, 320);
  await guest.locator("textarea").fill("Maize leaves look burned");
  await guest.getByRole("button", { name: "Send message" }).click();
  await answerCrop(guest, "Maize");
  await expect(guest.locator("textarea")).toHaveValue("Maize leaves look burned");
  await expect(guest.getByText(/observed signs/i)).toHaveCount(0);

  await admin.goto("/admin/dashboard");
  await admin.getByLabel("What was fixed, and who checked it?").fill("Filter updated. Checked by Ada.");
  await fits(admin, 390);
  await admin.getByRole("button", { name: "Resume answers" }).click();
  await expect(admin.getByText("Pause AI answers")).toBeVisible();
  await expect(admin.getByRole("region", { name: "Answers paused" })).toHaveCount(0);

  await guest.getByRole("button", { name: "Send message" }).click();
  await expect(guest.getByText(/observed signs/i).first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(notice(page)).toHaveCount(0);
  await expect(page.getByText(/observed signs/i)).toHaveCount(2, { timeout: 60_000 });
  expect(page.url()).toBe(chat);
  await Promise.all([admin, manager, guest].map((tab) => tab.context().close()));
});

test("a stolen staff account is shut out at once, and what it opened can be traced", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const fresh = async () => (await browser.newContext()).newPage();
  const [admin, stolen] = [await fresh(), await fresh()];
  const email = uniqueEmail("stolen"), password = "Stolen-own-password";
  await signUp(page, { email: uniqueEmail("disclosure-farmer") });
  await page.locator("input[type=file]").setInputFiles(await taggedPhoto());
  await sendSymptom(page, "Spots on my tomato leaves", "Tomato");
  const chat = await chatNumber(page);
  const { rows: [{ id: photo }] } = await db.query(
    "select i.public_id as id from message_images i join messages m on m.id = i.message_id where m.conversation_id = $1", [chat]);

  await signUpAdmin(admin, { email: uniqueAdminEmail() });
  await admin.goto("/admin/admins");
  await join(stolen, await invite(admin, "Stolen Account", email, "manager"), password);
  await setUpSecondStep(stolen, email, password);
  const open = () => stolen.request.get(`/api/photos/${photo}`).then((reply) => reply.status());
  expect(await open()).toBe(200);
  expect(await open()).toBe(200);

  // Contain it.
  await admin.goto("/admin/admins");
  await admin.locator("main li").filter({ hasText: email }).getByRole("button", { name: "Ban", exact: true }).click();
  await admin.getByRole("dialog").getByRole("button", { name: "Ban account" }).click();
  await expect(admin.locator("main li").filter({ hasText: email })).toContainText("Banned");
  expect(await open()).toBe(404);
  await stolen.goto("/admin/dashboard");
  await expect(stolen).toHaveURL(/\/login/);

  // Work out whose information was opened.
  await admin.goto("/admin/activity");
  await admin.getByLabel("Search by name or email").fill(email);
  await admin.getByRole("button", { name: "Filter", exact: true }).click();
  const entry = admin.locator("main li").filter({ hasText: "Opened a crop photo" });
  await expect(entry).toHaveCount(1);
  await expect(entry).toContainText(`Chat ${await reference(chat)}`);
  await Promise.all([admin, stolen].map((tab) => tab.context().close()));
});
