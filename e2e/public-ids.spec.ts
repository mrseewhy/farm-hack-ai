import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { Pool } from "pg";
import { chatCleanup, chatNumber, publicId, reference, sendSymptom, signUp, signUpAdmin, taggedPhoto, testIp, uniqueAdminEmail, uniqueEmail } from "./helpers";

test.skip(process.env.E2E_DISPOSABLE_DB !== "1" || Boolean(process.env.E2E_BASE_URL), "Disposable local database required");
const db = new Pool({ connectionString: process.env.DATABASE_URL });
let cleanUp: () => Promise<unknown>;
test.beforeAll(async () => {
  cleanUp = await chatCleanup(db);
  // Row numbers nobody could mistake for anything else: 77 and the table, then a count.
  for (const [table, start] of [["conversations", 771000001], ["messages", 772000001], ["message_images", 773000001], ["assessments", 774000001],
    ["safety_reviews", 775000001], ["assessment_jobs", 776000001], ["answer_reports", 777000001], ["follow_ups", 778000001]] as const) {
    await db.query(`select setval('${table}_id_seq', greatest($1, (select coalesce(max(id), 0) + 1 from ${table})))`, [start]);
  }
});
test.afterAll(async () => { await cleanUp(); await db.end(); });

/** Everything the browser asks for and receives, with the address bar and the page itself. */
function record(page: Page) {
  const waiting: Promise<void>[] = [];
  const leaks: string[] = [];
  const check = (where: string, text: string) => { for (const [found] of text.matchAll(/.{0,40}\b77[1-8]0000\d\d\b.{0,20}/g)) leaks.push(`${where}: ${found}`); };
  page.on("request", (request) => {
    check("address", request.url());
    if (!request.headers()["content-type"]?.startsWith("multipart")) check("sent", request.postData() ?? "");
  });
  page.on("response", (response) => {
    if (/_next\/static|\.(png|svg|ico|woff2)/.test(response.url()) || response.status() === 304) return;
    waiting.push(response.text().then((text) => check(new URL(response.url()).pathname, text), () => {}));
  });
  return async () => {
    check("page", await page.content());
    check("bar", page.url());
    await Promise.all(waiting);
    return leaks;
  };
}

test("a farmer's and a guest's browser never receives a row number", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const leaks = record(page);
  await signUp(page, { email: uniqueEmail("hidden") });
  await page.locator("input[type=file]").setInputFiles(await taggedPhoto());
  await sendSymptom(page, "Spots on the leaves");
  await expect(page).toHaveURL(/\/chat\/[0-9a-f]{8}-[0-9a-f-]{27}$/);
  const chat = await chatNumber(page);
  expect(chat).toBeGreaterThan(771000000);
  await page.reload();
  await page.getByRole("button", { name: "Report a concern" }).click();
  await page.getByRole("radio", { name: "It could be harmful" }).check();
  await page.getByRole("button", { name: "Send report" }).click();
  await page.getByRole("button", { name: "Ask us to contact you" }).click();
  await page.getByLabel("Your phone number").fill("0800 000 1234");
  await page.getByRole("button", { name: "I agree, contact me" }).click();
  await expect(page.getByText("You agreed that we may contact you.")).toBeVisible();
  await page.getByRole("button", { name: /was this advice helpful/i }).click();
  await page.getByRole("button", { name: "Did not help" }).click();
  await page.getByLabel(/what did you observe|what happened|observ/i).fill("More spots");
  await page.getByRole("button", { name: /submit feedback/i }).click();
  await expect(page.getByText(/thank you for your feedback/i)).toBeVisible();
  // A question that fails, is retried and waits, then a withdrawal the farmer confirms.
  await page.locator("textarea").fill("e2e-force-provider-failure");
  await page.getByRole("button", { name: "Send message" }).click();
  await page.getByRole("button", { name: "Retry analysis" }).click();
  // The page checks for changes only when it is not sending.
  await expect(page.getByText("Please wait 15 seconds before retrying.")).toBeVisible();
  await db.query(`insert into safety_reviews (assessment_id, admin_id, decision, notes, correction) select id, 'test', 'unsafe', 'n', 'Water only' from assessments where conversation_id = $1`, [chat]);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByText("Water only")).toBeVisible();
  await page.getByRole("button", { name: /i have read|i’ve read|read this/i }).click();
  await expect.poll(async () => (await db.query("select 1 from safety_reviews r join assessments a on a.id = r.assessment_id where a.conversation_id = $1 and r.acknowledged_at is not null", [chat])).rowCount).toBe(1);
  await page.getByRole("link", { name: "Profile & settings" }).click();
  await expect(page).toHaveURL(new RegExp(`/profile\\?chat=${await publicId("conversations", chat)}$`));
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /download/i }).first().click();
  const file = await readFile((await (await download).path())!, "utf8");
  expect(file).toContain("Spots on the leaves");
  expect(file.match(/\b77[1-8]0000\d\d\b/g)).toBeNull();
  // The same message goes by one id throughout the file.
  const [saved] = JSON.parse(file).conversations;
  expect(saved.messages.map((message: { id: string }) => message.id)).toContain(saved.reports[0].messageId);
  await page.goto("/profile/activity");
  await page.goto("/chat");
  await expect(page.getByRole("button", { name: "Spots on the leaves", exact: true })).toBeVisible();
  expect(await leaks()).toEqual([]);

  // Its number opens nothing, for its own farmer or anyone else. Neither does another id.
  for (const address of [chat, "1", "00000000-0000-4000-8000-000000000000", "x"]) {
    await page.goto(`/chat/${address}`);
    await expect(page).toHaveURL(/\/chat$/);
  }
  const link = `/chat/${await publicId("conversations", chat)}`;
  const other = await (await browser.newContext()).newPage();
  await other.goto(link);
  await expect(other).toHaveURL("/login");
  await signUp(other, { email: uniqueEmail("curious") });
  await other.goto(link);
  await expect(other).toHaveURL(/\/chat$/);
  await expect(other.getByText("Spots on the leaves")).toHaveCount(0);

  // A guest, including moving their chat into an account.
  const guest = await (await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": testIp() } })).newPage();
  const guestLeaks = record(guest);
  await guest.goto("/chat");
  await guest.locator("input[type=file]").setInputFiles(await taggedPhoto());
  await guest.locator("textarea").fill("Curled leaves");
  await guest.getByRole("button", { name: "Send message" }).click();
  await expect(guest.getByText("Observed signs")).toBeVisible();
  await guest.getByText("Sharing this phone?").click();
  await expect(guest.getByText(/Chat number [0-9A-F]{4}-[0-9A-F]{4}\./)).toBeVisible();
  await guest.getByRole("link", { name: "Create an account" }).click();
  await guest.getByLabel(/full name/i).fill("Ada");
  await guest.getByLabel(/email address/i).fill(uniqueEmail("moved"));
  await guest.getByLabel(/^password$/i).fill("Vunata-e2e-2026");
  await guest.getByRole("checkbox").check();
  await guest.getByRole("button", { name: /create account/i }).click();
  await expect(guest).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  await expect(guest.getByRole("main").getByText("Curled leaves", { exact: true })).toBeVisible();
  expect(await guestLeaks()).toEqual([]);

  // Staff use the same kind of link, and see a short code in place of a number.
  const staff = await (await browser.newContext()).newPage();
  await signUpAdmin(staff, { email: uniqueAdminEmail() });
  const called = await reference(chat);
  await staff.getByRole("link", { name: new RegExp(`Conversation ${called} ·`) }).first().click();
  await expect(staff).toHaveURL(/\/admin\/review\/[0-9a-f-]{36}\?answer=[0-9a-f-]{36}$/);
  await expect(staff.getByRole("heading", { level: 1, name: `Conversation ${called}` })).toBeVisible();
  await staff.goto(`/admin/review/${called.toLowerCase()}`);
  await expect(staff.getByRole("heading", { level: 1, name: `Conversation ${called}` })).toBeVisible();
  await staff.goto(`/admin/review/${chat}`);
  await expect(staff).toHaveURL("/admin/dashboard");
  await staff.goto("/admin/activity?view=mine");
  await expect(staff.locator("main li").filter({ hasText: "Opened a crop report" }).first()).toContainText(`Chat ${called}`);
  await Promise.all([other, guest, staff].map((tab) => tab.context().close()));
});
