import { expect, test, type Page } from "@playwright/test";
import { Pool } from "pg";
import { chatCleanup, networkKey, sendSymptom, signUp, testIp, uniqueEmail, chatNumber, publicId } from "./helpers";

test.skip(process.env.E2E_DISPOSABLE_DB !== "1" || Boolean(process.env.E2E_BASE_URL), "Disposable local database required");
const db = new Pool({ connectionString: process.env.DATABASE_URL });
let cleanUp: () => Promise<unknown>;
test.beforeAll(async () => { cleanUp = await chatCleanup(db); });
test.afterAll(async () => { await cleanUp(); await db.end(); });

const nav = (page: Page) => page.getByRole("navigation", { name: "Your conversations" });
const titles = (page: Page) => nav(page).locator("[data-chat]");
const older = (page: Page) => nav(page).getByRole("button", { name: "Show older chats" });
const look = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));
const unsafe = (chat: number) => db.query(`insert into safety_reviews (assessment_id, admin_id, decision, notes, correction)
  select id, 'test', 'unsafe', 'Checked', 'Water the plants instead' from assessments where conversation_id = $1`, [chat]);

async function farmer(page: Page, prefix: string) {
  const email = uniqueEmail(prefix);
  await signUp(page, { email });
  return (await db.query('select id from "user" where email = $1', [email])).rows[0].id as string;
}
/** Warnings from the chat's own background reads. */
function complaints(page: Page) {
  const found: string[] = [];
  page.on("console", (message) => { if (message.type() === "error" && /could not read|failed to (load|fetch)/i.test(message.text()) && !/the server responded/.test(message.text())) found.push(message.text()); });
  page.on("pageerror", (error) => found.push(error.message));
  return found;
}

test("a farmer with 65 chats can reach, reopen and delete chat 51", async ({ page }) => {
  const user = await farmer(page, "many");
  await db.query(`insert into conversations (user_id, title, updated_at) select $1, 'Chat number ' || n, now() - make_interval(hours => n) from generate_series(1, 65) n`, [user]);
  await db.query(`insert into messages (conversation_id, role, content) select id, 'user', 'Words of ' || title from conversations where user_id = $1`, [user]);
  await page.goto("/chat");
  await expect(titles(page)).toHaveCount(30);
  // By keyboard. Focus moves to the first chat that was added.
  await older(page).focus();
  await page.keyboard.press("Enter");
  await expect(titles(page)).toHaveCount(60);
  await expect(titles(page).nth(30)).toBeFocused();
  await expect(titles(page).nth(50)).toHaveText("Chat number 51");
  await older(page).click();
  await expect(titles(page)).toHaveCount(65);
  await expect(older(page)).toHaveCount(0);
  expect(await titles(page).allInnerTexts()).toEqual(Array.from({ length: 65 }, (_, i) => `Chat number ${i + 1}`));

  await titles(page).nth(50).click();
  await expect(page.getByRole("main").getByText("Words of Chat number 51")).toBeVisible();
  const id = await chatNumber(page);
  // It is beyond the first page again after the change of page, and can still be deleted.
  await older(page).click();
  await expect(titles(page)).toHaveCount(60);
  await expect(nav(page).locator('[aria-current="page"]')).toHaveText("Chat number 51");
  page.once("dialog", (dialog) => dialog.accept());
  await nav(page).locator("div", { has: page.locator(`[data-chat="${await publicId("conversations", id)}"]`) }).last().getByRole("button", { name: "Delete conversation" }).click();
  await expect(page).toHaveURL(/\/chat$/);
  expect((await db.query("select 1 from conversations where id = $1", [id])).rowCount).toBe(0);
  await older(page).click();
  await expect(titles(page)).toHaveCount(60);
  await expect(nav(page).getByText("Chat number 51", { exact: true })).toHaveCount(0);

  // The same list in the phone drawer.
  await page.setViewportSize({ width: 320, height: 640 });
  await page.reload();
  await page.getByRole("button", { name: "Your conversations" }).click();
  await older(page).click();
  await expect(titles(page)).toHaveCount(60);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test("an open chat asks for changes cheaply, and a withdrawal still arrives", async ({ page }) => {
  await farmer(page, "cheap");
  await sendSymptom(page, "Yellow leaves");
  const chat = await chatNumber(page);
  await page.reload();
  await expect(page.getByText("Observed signs")).toBeVisible();
  // The list and the reminder load once at the start.
  await expect(titles(page)).toHaveCount(1);
  await page.waitForLoadState("networkidle");
  const asked: string[] = [];
  page.on("request", (request) => { if (/\/chat/.test(request.url())) asked.push(`${request.method()} ${new URL(request.url()).pathname}`); });
  const status = page.waitForResponse(/\/api\/chat\/status/);
  await look(page);
  const size = (await (await status).body()).length;
  await page.waitForTimeout(500);
  // Nothing changed, so the chat itself is not sent again.
  expect(asked).toEqual(["GET /api/chat/status"]);
  const whole = JSON.stringify((await db.query("select m.*, a.structured_result from messages m left join assessments a on a.assistant_message_id = m.id where m.conversation_id = $1", [chat])).rows).length;
  console.log(`SIZE status ${size} bytes, short chat at least ${whole} bytes`);
  expect(size).toBeLessThan(60);

  await unsafe(chat);
  await look(page);
  await expect(page.getByText("Water the plants instead")).toBeVisible();
  await expect(page.getByText("Observed signs")).toHaveCount(0);
});

test("leaving, signing out and losing the connection are quiet, and a real fault is not", async ({ page, context }) => {
  const found = complaints(page);
  await farmer(page, "quiet");
  await sendSymptom(page, "Holes in leaves");
  const chat = await chatNumber(page);
  // Hold the background reads, then leave while they wait.
  const hold = (url: RegExp) => page.route(url, async (route) => { await new Promise((done) => setTimeout(done, 1500)); await route.continue().catch(() => {}); });
  await hold(/\/api\/chat\/(list|reminder|status)/);
  await page.goto(`/chat/${await publicId("conversations", chat)}`);
  await page.goto("/about");
  await page.goto(`/chat/${await publicId("conversations", chat)}`);
  await page.getByRole("link", { name: "Profile & settings" }).click();
  await expect(page).toHaveURL(/\/profile/);
  await page.goto(`/chat/${await publicId("conversations", chat)}`);
  await look(page);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/login");
  await page.waitForTimeout(1800);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  expect(found).toEqual([]);

  // Offline: nothing is lost or reported. Back online, it catches up by itself.
  await farmer(page, "offline");
  await sendSymptom(page, "Holes in leaves");
  const second = await chatNumber(page);
  await context.setOffline(true);
  await look(page);
  await unsafe(second);
  await page.waitForTimeout(500);
  await expect(page.getByText("Observed signs")).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText("Water the plants instead")).toBeVisible();
  expect(found).toEqual([]);

  // The server fails: say so, keep the page working, and recover on request.
  await page.route(/\/api\/chat\/list/, (route) => route.fulfill({ status: 500, body: "{}" }));
  await page.reload();
  await expect(nav(page).getByText("We couldn’t load your chats. They are still saved.")).toBeVisible();
  await expect.poll(() => found.length).toBeGreaterThan(0);
  expect(found.every((text) => text === "Could not read /api/chat/list: 500")).toBe(true);
  await page.unrouteAll();
  await nav(page).getByRole("button", { name: "Try again" }).click();
  await expect(titles(page)).toHaveCount(1);
  await expect(nav(page).getByText(/couldn’t load/)).toHaveCount(0);
});

test("background reads answer only for the right person", async ({ page, browser }) => {
  const user = await farmer(page, "owner");
  await sendSymptom(page, "Yellow leaves");
  const chat = await chatNumber(page);
  const status = async (tab: Page, query: string) => (await tab.request.get(`/api/chat/${query}`)).status();
  const link = await publicId("conversations", chat);
  expect(await status(page, `status?id=${link}`)).toBe(200);
  expect(await status(page, `status?id=${chat}`)).toBe(404);
  expect(await status(page, "list?before=nonsense")).toBe(400);
  const other = await (await browser.newContext()).newPage();
  for (const query of [`status?id=${link}`, "status", "list", "reminder"]) expect(await status(other, query)).toBe(401);
  await farmer(other, "other");
  expect(await status(other, `status?id=${link}`)).toBe(404);
  await other.context().close();
  // Signed out elsewhere, such as after a ban: the open chat closes at the next check.
  await db.query('delete from "session" where "userId" = $1', [user]);
  await look(page);
  await expect(page).toHaveURL("/login");

  // A guest's chat is found by its private receipt, and a withdrawal reaches it too.
  const guest = await (await browser.newContext()).newPage();
  const ip = testIp();
  await guest.setExtraHTTPHeaders({ "x-forwarded-for": ip });
  await guest.goto("/chat");
  await guest.locator("textarea").fill("Curled leaves");
  await guest.getByRole("button", { name: "Send message" }).click();
  await expect(guest.getByText("Observed signs")).toBeVisible();
  expect(await status(guest, "status")).toBe(200);
  const { rows: [{ id }] } = await db.query("select m.conversation_id id from guest_slots g join messages m on m.id = g.message_id where g.network_key = $1", [networkKey(ip)]);
  await unsafe(id);
  await look(guest);
  await expect(guest.getByText("Water the plants instead")).toBeVisible();
  await db.query("update conversations set created_at = created_at - interval '25 hours' where id = $1", [id]);
  await look(guest);
  await expect(guest.getByText("Water the plants instead")).toHaveCount(0);
  await guest.context().close();
});
