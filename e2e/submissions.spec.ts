import { expect, test, type Page, type Route } from "@playwright/test";
import { Pool } from "pg";
import { signUp, taggedPhoto, uniqueEmail, networkKey, testIp, chatNumber, publicId } from "./helpers";

test.skip(process.env.E2E_DISPOSABLE_DB !== "1" || Boolean(process.env.E2E_BASE_URL), "Disposable local database required");
const db = new Pool({ connectionString: process.env.DATABASE_URL });
test.afterAll(() => db.end());

const headers = { authorization: "Bearer local-e2e-cron" };
const sendButton = (page: Page) => page.getByRole("button", { name: "Send message" });
const answer = (page: Page) => page.getByText(/observed signs/i).first();
const isSave = (route: Route) => route.request().postData()?.includes('"role":"user"') ?? false;
const isForm = (route: Route) => Boolean(route.request().headers()["content-type"]?.startsWith("multipart/form-data"));
const posts = async (page: Page, act: (route: Route) => Promise<void>) => page.route("**/chat**", (route) =>
  route.request().method() === "POST" ? act(route) : route.continue());
/** The server does the work, but the phone never hears back. */
const loseReply = async (route: Route) => { await route.fetch(); await route.abort(); };

async function farmer(page: Page, prefix: string) {
  const email = uniqueEmail(prefix);
  await signUp(page, { email });
  await expect(page.locator("textarea")).toBeEnabled();
  const { rows: [{ id }] } = await db.query('select id from "user" where email = $1', [email]);
  return async () => (await db.query(`select
    (select count(*)::int from messages m join conversations c on c.id = m.conversation_id where c.user_id = $1 and m.role = 'user') questions,
    (select count(*)::int from messages m join conversations c on c.id = m.conversation_id where c.user_id = $1 and m.role = 'assistant') replies,
    (select count(*)::int from message_images i join messages m on m.id = i.message_id join conversations c on c.id = m.conversation_id where c.user_id = $1) photos,
    (select count(*)::int from assessment_usage where user_id = $1) charged`, [id])).rows[0];
}

test("two taps at once, then a lost reply, still save and charge one question", async ({ page }) => {
  const count = await farmer(page, "taps");
  await page.locator("textarea").fill("Yellow leaves");
  let saves = 0;
  await posts(page, async (route) => {
    if (!isSave(route)) return route.continue();
    saves += 1;
    return saves === 1 ? loseReply(route) : route.continue();
  });
  await sendButton(page).evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  await expect(page.getByText(/could not send your message/i)).toBeVisible();
  await expect(page.locator("textarea")).toHaveValue("Yellow leaves");
  expect(saves).toBe(1);
  expect(await count()).toEqual({ questions: 1, replies: 0, photos: 0, charged: 1 });

  await sendButton(page).click();
  await expect(answer(page)).toBeVisible();
  expect(await count()).toEqual({ questions: 1, replies: 1, photos: 0, charged: 1 });

  // The same words again on purpose are a new question.
  await page.locator("textarea").fill("Yellow leaves");
  await sendButton(page).click();
  await expect(page.getByText(/observed signs/i)).toHaveCount(2);
  expect(await count()).toEqual({ questions: 2, replies: 2, photos: 0, charged: 2 });
});

test("a photo that arrived is used even when its reply is lost", async ({ page }) => {
  const count = await farmer(page, "lost-photo");
  await posts(page, (route) => isForm(route) ? loseReply(route) : route.continue());
  await page.locator("textarea").fill("Spots on the leaves");
  await page.locator("input[type=file]").setInputFiles(await taggedPhoto());
  await sendButton(page).click();
  await expect(page.getByText(/test crop photo was attached/i)).toBeVisible();
  expect(await count()).toEqual({ questions: 1, replies: 1, photos: 1, charged: 1 });
});

test("a question whose photo never arrived waits for the farmer to decide", async ({ page, request }) => {
  const count = await farmer(page, "no-photo");
  // The connection goes right after the words are saved.
  let saved = false;
  await posts(page, async (route) => {
    if (saved) return route.abort();
    if (isSave(route)) saved = true;
    return route.continue();
  });
  await page.locator("textarea").fill("Holes in the leaves");
  await page.locator("input[type=file]").setInputFiles(await taggedPhoto());
  await sendButton(page).click();
  await expect(sendButton(page)).toBeEnabled();
  await expect(page.locator("textarea")).toHaveValue("Holes in the leaves");
  const chat = await chatNumber(page);
  await page.unrouteAll();

  const missing = page.getByText("Your photo didn’t arrive, so we haven’t checked this question yet.");
  await page.goto(`/chat/${await publicId("conversations", chat)}`);
  await expect(page.getByText("Uploading photo…")).toBeVisible();
  await expect(missing).toHaveCount(0);
  await db.query("update messages set created_at = created_at - interval '3 minutes' where conversation_id = $1", [chat]);
  // The worker leaves it alone.
  expect((await request.get("/api/cron/retry-assessments", { headers })).ok()).toBe(true);
  expect(await count()).toEqual({ questions: 1, replies: 0, photos: 0, charged: 1 });

  await page.setViewportSize({ width: 320, height: 680 });
  await page.reload();
  await expect(missing).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await expect(page.getByRole("button", { name: "Retry analysis" })).toHaveCount(0);

  // Take it back in one tab. The words return and the daily place is free again.
  const other = await page.context().newPage();
  await other.goto(`/chat/${await publicId("conversations", chat)}`);
  await expect(other.getByRole("button", { name: "Send without the photo" })).toBeEnabled();
  await page.getByRole("button", { name: "Remove and start again" }).click();
  await expect(page).toHaveURL(/\/chat$/);
  await expect(page.locator("textarea")).toHaveValue("Holes in the leaves");
  expect(await count()).toEqual({ questions: 0, replies: 0, photos: 0, charged: 0 });
  await other.close();
});

test("a farmer can go on without a missing photo", async ({ page }) => {
  const count = await farmer(page, "without-photo");
  let saved = false;
  await posts(page, async (route) => {
    if (saved) return route.abort();
    if (isSave(route)) saved = true;
    return route.continue();
  });
  await page.locator("textarea").fill("Curled leaves");
  await page.locator("input[type=file]").setInputFiles(await taggedPhoto());
  await sendButton(page).click();
  await expect(sendButton(page)).toBeEnabled();
  const chat = await chatNumber(page);
  await page.unrouteAll();
  await db.query("update messages set created_at = created_at - interval '3 minutes' where conversation_id = $1", [chat]);
  await page.goto(`/chat/${await publicId("conversations", chat)}`);
  await page.getByRole("button", { name: "Send without the photo" }).click();
  await expect(answer(page)).toBeVisible();
  expect(await count()).toEqual({ questions: 1, replies: 1, photos: 0, charged: 1 });
});

test("a question is answered even if the farmer's phone goes off after sending", async ({ page, request }) => {
  const count = await farmer(page, "gone");
  let saved = false;
  await posts(page, async (route) => {
    if (saved) return route.abort();
    if (isSave(route)) { saved = true; return loseReply(route); }
    return route.continue();
  });
  await page.locator("textarea").fill("Wilting at noon");
  await sendButton(page).click();
  await expect(page.getByText(/could not send your message/i)).toBeVisible();
  const { rows: [{ id }] } = await db.query("select conversation_id id from messages where content = 'Wilting at noon' order by id desc limit 1");
  await page.goto("about:blank");
  await page.unrouteAll();

  await db.query("update assessment_jobs set available_at = (now() at time zone 'UTC') - interval '1 minute' where conversation_id = $1", [id]);
  expect((await request.get("/api/cron/retry-assessments", { headers })).ok()).toBe(true);
  await page.goto(`/chat/${await publicId("conversations", id)}`);
  await expect(answer(page)).toBeVisible();
  expect(await count()).toEqual({ questions: 1, replies: 1, photos: 0, charged: 1 });
});

test("a guest whose reply is lost still opens their own answer, and can undo a missing photo", async ({ page, browser }) => {
  const ip = testIp();
  await page.setExtraHTTPHeaders({ "x-forwarded-for": ip });
  await page.goto("/chat");
  await expect(page.locator("textarea")).toBeEnabled();
  await posts(page, (route) => isForm(route) ? loseReply(route) : route.continue());
  await page.locator("textarea").fill("Brown patches");
  await page.locator("input[type=file]").setInputFiles(await taggedPhoto());
  await sendButton(page).click();
  await expect(page.getByText(/test crop photo was attached/i)).toBeVisible();
  await expect(page.getByText("Brown patches")).toBeVisible();
  await page.unrouteAll();
  const stranger = await (await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": ip } })).newPage();
  await stranger.goto("/chat");
  expect(await stranger.content()).not.toContain("Brown patches");
  await stranger.context().close();

  // The same chat as if the server had stopped before the photo arrived.
  const { rows: [{ id, chat }] } = await db.query(
    "select m.id, m.conversation_id chat from guest_slots g join messages m on m.id = g.message_id where g.network_key = $1", [networkKey(ip)]);
  await db.query("delete from assessments where message_id = $1", [id]);
  await db.query("delete from messages where conversation_id = $1 and role = 'assistant'", [chat]);
  await db.query("delete from message_images where message_id = $1", [id]);
  await db.query("delete from assessment_jobs where message_id = $1", [id]);
  await db.query("update messages set awaiting_photo = true, created_at = created_at - interval '3 minutes' where id = $1", [id]);
  await page.reload();
  await page.getByRole("button", { name: "Remove and start again" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /what’s happening/i })).toBeVisible();
  expect((await db.query("select 1 from guest_slots where network_key = $1", [networkKey(ip)])).rowCount).toBe(0);
  await page.locator("textarea").fill("Brown patches again");
  await sendButton(page).click();
  await expect(answer(page)).toBeVisible();
});
