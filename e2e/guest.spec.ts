import { test, expect, type Page } from "@playwright/test";
import { Pool } from "pg";
import { chatCleanup, expectCleanPhoto, taggedPhoto, answerCrop, sendSymptom, signUp, signUpAdmin, uniqueAdminEmail, uniqueEmail, networkKey, testIp, reference, publicId } from "./helpers";

const local = ["localhost", "127.0.0.1", "[::1]"];
test.skip(
  process.env.E2E_DISPOSABLE_DB !== "1" ||
    !local.includes(new URL(process.env.DATABASE_URL ?? "http://invalid").hostname) ||
    Boolean(process.env.E2E_BASE_URL),
  "Guest tests exercise the development IP header on a disposable local DB"
);

const db = new Pool({ connectionString: process.env.DATABASE_URL });
let cleanUp: () => Promise<unknown>;
test.beforeAll(async () => { cleanUp = await chatCleanup(db); });
test.afterAll(async () => { await cleanUp(); await db.end(); });

async function guest(page: Page, ip: string) {
  await page.setExtraHTTPHeaders({ "x-forwarded-for": ip });
  await page.goto("/chat");
  await expect(page.locator("textarea")).toBeEnabled();
  // No account prompt before the first question. The menu alone offers the way back in.
  await expect(page.locator('main a[href^="/login"], a[href^="/signup"], a[href*="from=chat"]')).toHaveCount(0);
}

test("signup automatically reopens the same private guest question and photo", async ({ page, browser }) => {
  const ip = testIp();
  const question = "Why are the lower leaves on my maize yellow?";
  await page.setViewportSize({ width: 320, height: 680 });
  await guest(page, ip);
  await page.getByRole("button", { name: "Crop", exact: true }).click();
  await page.getByRole("button", { name: "Maize" }).click();
  // The menu fades out, so its own Maize button can still be there for a moment.
  await expect(page.getByRole("button", { name: "Maize" })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Maize" })).toBeVisible();
  await page.locator("input[type=file]").setInputFiles(await taggedPhoto());
  await page.locator("textarea").fill(question);
  await page.getByRole("button", { name: /send message/i }).click();
  await expect(page.getByText(/test crop photo was attached/i)).toBeVisible();
  await expect(page).toHaveURL(/\/chat$/);
  await expect(page.locator("textarea")).toBeEnabled();
  await expect(page.locator("#account")).toHaveCount(0);
  const prompt = page.getByRole("heading", { name: /sign in or create an account/i });
  await expect(prompt).toBeVisible();
  expect((await prompt.boundingBox())!.y).toBeGreaterThan((await page.getByText(/observed signs/i).boundingBox())!.y);
  await page.reload();
  await expect(page.getByRole("main").getByText(question)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  const saved = await db.query(
    "select m.content, m.conversation_id from guest_slots g join messages m on m.id=g.message_id where g.network_key=$1", [networkKey(ip)]
  );
  expect(saved.rows[0].content).toBe(question);
  const id = saved.rows[0].conversation_id;
  const photos = await db.query("select i.public_id as id, i.secure_url from message_images i join messages m on m.id=i.message_id where m.conversation_id=$1", [id]);
  expect(photos.rows[0].secure_url).toBeNull();
  const photo = `/api/photos/${photos.rows[0].id}`;
  await expectCleanPhoto(page, photo);
  const other = await browser.newPage({ extraHTTPHeaders: { "x-forwarded-for": ip } });
  await other.goto("/chat");
  await expect(other.locator("textarea")).toBeEnabled();
  expect(await other.content()).not.toContain(question);
  // Sharing a network is not enough, and an old receipt stops working.
  expect((await other.request.get(photo)).status()).toBe(404);
  const age = (sign: string) => db.query(`update conversations set created_at = created_at ${sign} interval '25 hours' where id = $1`, [id]);
  await age("-");
  expect((await page.request.get(photo)).status()).toBe(404);
  await age("+");
  expect((await page.request.get(photo)).status()).toBe(200);
  await other.goto(`/chat/${id}`);
  await expect(other).toHaveURL(/\/login$/);
  await other.close();

  await page.locator("textarea").fill("What should I check tomorrow?");
  await page.getByRole("link", { name: "Create an account" }).click();
  await expect(page).toHaveURL(/\/signup\?from=chat$/);
  await page.locator("#account").getByRole("link", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/login\?from=chat/);
  await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
  await expect(page.getByRole("link", { name: "Back to your chat" })).toHaveAttribute("href", "/chat");
  await page.locator("#account").getByRole("link", { name: "Create an account" }).click();
  await page.getByLabel(/full name/i).fill("E2E Guest");
  await page.getByLabel(/email address/i).fill(uniqueEmail("guest"));
  await page.getByLabel(/^password$/i).fill("Vunata-e2e-2026");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(new RegExp(`/chat/${await publicId("conversations", id)}$`));
  await expect(page.getByRole("main").getByText(question)).toBeVisible();
  await expect(page.getByText(/test crop photo was attached/i)).toBeVisible();
  expect((await page.context().cookies()).some(c => c.name === "farmhack-guest")).toBe(false);
  await expect(page.locator("textarea")).toHaveValue("What should I check tomorrow?");
  await page.getByRole("button", { name: /send message/i }).click();
  await expect(page.getByText(/observed signs/i)).toHaveCount(2);
});

test("an unrelated signup leaves the guest conversation private", async ({ page }) => {
  await guest(page, testIp());
  const question = "Can I grow tomatoes under a shade net?";
  await page.locator("textarea").fill(question);
  await page.locator("textarea").press("Enter");
  await answerCrop(page, "Other / not sure");
  await expect(page.getByText(/observed signs/i)).toBeVisible();
  await signUp(page, { email: uniqueEmail("separate") });
  await expect(page).toHaveURL("/chat");
  await expect(page.getByRole("main")).not.toContainText(question);
  expect((await page.context().cookies()).some(c => c.name === "farmhack-guest")).toBe(true);
});

test("two simultaneous guests cannot share the last place on a connection", async ({ page, browser }) => {
  const second = await browser.newPage();
  const ip = testIp();
  await Promise.all([guest(page, ip), guest(second, ip)]);
  await db.query("insert into guest_slots (network_key) select $1 from generate_series(1, 9)", [networkKey(ip)]);
  await Promise.all([page, second].map(async (tab, index) => {
    await tab.locator("textarea").fill(`Maize looks dry in field ${index}`);
    await tab.getByRole("button", { name: /send message/i }).click();
    await answerCrop(tab, "Maize");
    await expect(tab.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
    await expect(tab).toHaveURL(/\/chat$/);
  }));
  const counts = await db.query(
    "select count(*)::int n from guest_slots g join assessments a on a.message_id=g.message_id where g.network_key=$1", [networkKey(ip)]
  );
  expect(counts.rows[0].n).toBe(1);
  await expect.poll(async () => {
    const tabs = [page, second];
    const replies = await Promise.all(tabs.map(tab => tab.getByText(/suggested actions/i).count()));
    const blocked = await Promise.all(tabs.map(tab => tab.getByRole("heading", { level: 1, name: /sign in or create an account/i }).count()));
    return [replies[0] + replies[1], blocked[0] + blocked[1]];
  }).toEqual([1, 1]);
  await second.close();
});

test("a provider outage queues the guest prompt and keeps the next turn gated", async ({ page }) => {
  const ip = testIp();
  await guest(page, ip);
  await page.locator("textarea").fill("e2e-force-provider-failure: brown spots");
  await page.getByRole("button", { name: /send message/i }).click();
  // An honest time, when the chat closes, and a way to try again now.
  await expect(page.getByText(/We’ll try again by about \d{1,2}:00 [ap]m( tomorrow)?\./)).toBeVisible();
  await expect(page.getByText(/You can open this chat on this device until \d{1,2}:\d\d [ap]m( tomorrow)?\./)).toBeVisible();
  const retry = page.getByRole("button", { name: /retry analysis/i });
  await retry.click();
  await expect(page.getByText("Please wait 15 seconds before retrying.")).toBeVisible();
  await page.setViewportSize({ width: 320, height: 680 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.reload();
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toHaveAttribute("href", "/login?from=chat");
  const jobs = await db.query(
    "select j.status from guest_slots g join assessment_jobs j on j.message_id=g.message_id where g.network_key=$1",
    [networkKey(ip)]
  );
  expect(jobs.rows).toEqual([{ status: "queued" }]);

  // A valid-looking cookie cannot extend the private transcript window.
  await db.query(
    "update conversations set created_at=(now() at time zone 'UTC') - interval '25 hours' where id=(select conversation_id from messages join guest_slots on guest_slots.message_id=messages.id where network_key=$1)",
    [networkKey(ip)]
  );
  await page.reload();
  await expect(page.locator("textarea")).toBeEnabled();
  expect(await page.content()).not.toContain("e2e-force-provider-failure");
});

test("a guest gets the answer by pressing Retry, and cannot retry without limit", async ({ page, browser }) => {
  const ip = testIp();
  await guest(page, ip);
  await page.locator("textarea").fill("e2e-force-provider-failure: curled leaves");
  await page.getByRole("button", { name: /send message/i }).click();
  const retry = page.getByRole("button", { name: /retry analysis/i });
  const own = "(select message_id from guest_slots where network_key=$1)";
  const cool = () => db.query(`update assessment_usage set attempted_at=null where message_id=${own}`, [networkKey(ip)]);
  const attempts = async () => (await db.query(`select attempts from assessment_jobs where message_id=${own}`, [networkKey(ip)])).rows[0].attempts;

  await expect(retry).toBeVisible();
  await cool();
  await retry.click();
  await expect(page.getByText("We still couldn’t answer. Your question is saved.")).toBeVisible();
  expect(await attempts()).toBe(1);

  // Two are kept for the worker. The database test covers an old page that still shows the button.
  await db.query(`update assessment_jobs set attempts=3 where message_id=${own}`, [networkKey(ip)]);
  await page.reload();
  await expect(page.getByText(/We’ll try again by about/)).toBeVisible();
  await expect(retry).toHaveCount(0);

  // Someone else on the same network sees none of it.
  const other = await (await browser.newContext()).newPage();
  await other.setExtraHTTPHeaders({ "x-forwarded-for": ip });
  await other.goto("/chat");
  await expect(other.locator("textarea")).toBeEnabled();
  expect(await other.content()).not.toContain("curled leaves");
  await other.context().close();

  await db.query(`update messages set content='curled leaves' where id=${own}`, [networkKey(ip)]);
  await db.query(`update assessment_jobs set attempts=1 where message_id=${own}`, [networkKey(ip)]);
  await cool();
  await page.reload();
  await retry.click();
  await expect(page.getByText(/observed signs/i).first()).toBeVisible({ timeout: 60_000 });
});

test("a returning farmer can sign in after one guest question and keep the reply", async ({ page, browser }) => {
  const email = uniqueEmail("returning");
  const password = "Vunata-e2e-2026";
  const account = await browser.newPage();
  await signUp(account, { email, password });
  await account.close();

  await page.setExtraHTTPHeaders({ "x-forwarded-for": testIp() });
  await page.goto("/");
  await page.getByRole("link", { name: "Ask Vunata" }).first().click();
  await expect(page).toHaveURL(/\/chat$/);
  await page.locator("textarea").fill("My pepper leaves turned yellow.");
  await page.getByRole("button", { name: /send message/i }).click();
  await answerCrop(page, "Pepper");
  await expect(page.getByText(/observed signs/i)).toBeVisible();
  await expect(page).toHaveURL(/\/chat$/);
  const followUp = "What if it spreads tomorrow?";
  await page.locator("textarea").fill(followUp);
  await page.locator("textarea").press("Enter");
  await expect(page).toHaveURL(/\/login\?from=chat/);
  await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
  await page.getByRole("link", { name: "Forgot password?" }).click();
  await expect(page).toHaveURL("/forgot-password?from=chat");
  await page.getByRole("link", { name: "Back to sign in" }).click();
  await expect(page).toHaveURL("/login?from=chat");
  await page.getByLabel(/email address/i).fill(email);
  await page.getByLabel(/^password$/i).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("main").getByText("My pepper leaves turned yellow.", { exact: true })).toBeVisible();
  await expect(page.locator("textarea")).toHaveValue(followUp);
  await expect(page.getByText(/observed signs/i)).toHaveCount(1);
  await page.getByRole("button", { name: /send message/i }).click();
  await expect(page.getByText(/observed signs/i)).toHaveCount(2);
});

test("a returning farmer opens saved chats, and the guest chat here stays where it was", async ({ page, browser }) => {
  const email = uniqueEmail("came-back"), password = "Vunata-e2e-2026";
  const before = await (await browser.newContext()).newPage();
  await signUp(before, { email, password });
  await sendSymptom(before, "Old leaves are curling");
  await before.context().close();
  const signIn = async () => {
    await page.getByLabel(/email address/i).fill(email);
    await page.getByLabel(/^password$/i).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
  };
  const receipt = async () => (await page.context().cookies()).find(({ name }) => name === "farmhack-guest")?.value;
  const main = page.getByRole("main");

  // Someone else asked a guest question on this phone.
  await page.setViewportSize({ width: 320, height: 680 });
  await guest(page, testIp());
  await page.locator("textarea").fill("Is my tomato thirsty?");
  await page.getByRole("button", { name: /send message/i }).click();
  await answerCrop(page, "Tomato");
  await expect(page.getByText(/observed signs/i)).toBeVisible();
  const held = await receipt();
  expect(held).toBeTruthy();

  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("navigation", { name: "Mobile" }).getByRole("link", { name: "Open saved chats" }).click();
  await expect(page).toHaveURL("/login");
  await expect(page.getByRole("link", { name: "Back to your chat" })).toHaveCount(0);
  await signIn();
  await expect(page).toHaveURL("/chat");
  await page.getByRole("button", { name: "Your conversations" }).click();
  await expect(page.getByRole("button", { name: "Old leaves are curling", exact: true })).toBeVisible();
  await expect(page.getByText("Is my tomato thirsty?")).toHaveCount(0);
  expect(await receipt()).toBe(held);
  const owner = await db.query("select c.user_id from conversations c join messages m on m.conversation_id = c.id where m.content = 'Is my tomato thirsty?' order by m.id desc limit 1");
  expect(owner.rows[0].user_id).toMatch(/^guest:/);

  // After signing out, the guest chat is still here. Its own link moves it.
  await page.context().clearCookies({ name: /session/ });
  await page.goto("/chat");
  await expect(main.getByText("Is my tomato thirsty?")).toBeVisible();
  await main.getByRole("link", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL("/login?from=chat");
  await signIn();
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  await expect(main.getByText("Is my tomato thirsty?", { exact: true })).toBeVisible();
  expect(await receipt()).toBeFalsy();
  // Once signed in, the menu on public pages goes straight to the chats.
  await page.goto("/about");
  for (const link of await page.getByRole("link", { name: "Open saved chats" }).all()) await expect(link).toHaveAttribute("href", "/chat");
});

test("unavailable guest access offers retry without a premature auth prompt", async ({ page }) => {
  await page.setExtraHTTPHeaders({ "x-forwarded-for": "unavailable" });
  await page.goto("/chat");
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(page.locator('main a[href^="/login"], a[href^="/signup"], a[href*="from=chat"]')).toHaveCount(0);
  await page.setExtraHTTPHeaders({ "x-forwarded-for": testIp() });
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator("textarea")).toBeEnabled();
});

test("guest chat fits before typing and opens guidance on demand", async ({ page }) => {
  await guest(page, testIp());
  const main = page.getByRole("main");
  for (const [width, height] of [[320, 520], [375, 667], [390, 844], [768, 1024], [1366, 768]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    expect(await main.evaluate(el => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(main.locator("textarea")).toBeInViewport({ ratio: 1 });
    await expect(main.getByRole("button", { name: "Photo tips" })).toBeInViewport({ ratio: 1 });
    await expect(main.getByText(/IP address|preliminary AI guidance/i)).toHaveCount(0);
    await expect(main.locator('a[href="/privacy"]')).toHaveCount(0);
  }
  // Phones use wider fonts than the computer this was designed on.
  await page.addStyleTag({ content: "* { font-family: Verdana, 'DejaVu Sans', sans-serif !important }" });
  await page.setViewportSize({ width: 320, height: 520 });
  for (const language of ["Yoruba", "Hausa", "Igbo", "English"]) {
    await main.locator("select").selectOption(language);
    expect(await main.evaluate(el => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth), language).toBe(true);
  }
  await page.setViewportSize({ width: 320, height: 568 });
  await page.getByRole("button", { name: "Symptoms" }).click();
  await page.getByRole("button", { name: "Yellowing leaves" }).click();
  await expect(page.locator("textarea")).toHaveValue("Yellowing leaves");
  await page.getByRole("button", { name: "Photo tips" }).click();
  await expect(page.getByText(/natural light/i)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText(/natural light/i)).toBeHidden();
  await expect(page.locator("textarea")).toHaveValue("Yellowing leaves");
});

test("follow-up button opens login without submitting a second guest turn", async ({ page }) => {
  const ip = testIp();
  await guest(page, ip);
  await page.locator("textarea").fill("My tomato leaves have holes.");
  await page.getByRole("button", { name: /send message/i }).click();
  await answerCrop(page, "Tomato");
  await expect(page.getByText(/observed signs/i)).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toHaveAttribute("href", "/login?from=chat");
  await page.locator("textarea").fill("Should I check nearby plants?");
  await page.getByRole("button", { name: /send message/i }).click();
  await expect(page).toHaveURL(/\/login\?from=chat$/);
  await expect(page.getByRole("link", { name: "Create an account" })).toHaveAttribute("href", "/signup?from=chat");
  const result = await db.query(
    "select count(*)::int n from messages where role='user' and conversation_id=(select conversation_id from messages join guest_slots on guest_slots.message_id=messages.id where network_key=$1)", [networkKey(ip)]
  );
  expect(result.rows[0].n).toBe(1);
  await page.getByRole("link", { name: "Back to your chat" }).click();
  await expect(page.locator("textarea")).toHaveValue("Should I check nearby plants?");
});

const spoken = [["Yoruba", "yo"], ["Hausa", "ha"], ["Igbo", "ig"], ["English", "en"]] as const;
const chooser = (page: Page) => page.locator("select").filter({ hasText: "Yoruba" });
const lang = (page: Page, code: string) => expect(page.locator("html")).toHaveAttribute("lang", code);

test("a guest's language survives a reload, and a saved chat or account keeps its own", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => { if (message.type() === "error" && /hydrat/i.test(message.text())) problems.push(message.text()); });
  await guest(page, testIp());
  for (const [language, code] of spoken) {
    await chooser(page).selectOption(language);
    await lang(page, code);
    const words = await page.locator("h1").innerText();
    await page.reload();
    await expect(chooser(page)).toHaveValue(language);
    await lang(page, code);
    await expect(page.locator("h1")).toHaveText(words);
  }

  // The chat keeps the language it was asked in, even after another tab changes the choice.
  await chooser(page).selectOption("Hausa");
  await page.locator("textarea").fill("Ganye sun yi rawaya");
  await page.locator("textarea").press("Enter");
  await expect(page.locator('a[href="/login?from=chat"]')).toBeVisible();
  await lang(page, "ha");
  await page.evaluate(() => localStorage.setItem("farmhack-language", "Igbo"));
  await page.reload();
  await lang(page, "ha");
  await page.evaluate(() => localStorage.setItem("farmhack-language", "Hausa"));

  // Sign-in follows the choice. The account then uses its own language.
  const email = uniqueEmail("speaks"), password = "Vunata-e2e-2026";
  const before = await (await browser.newContext()).newPage();
  await signUp(before, { email, password });
  await before.context().close();
  await db.query('update "user" set "preferredLanguage" = $1 where email = $2', ["Yoruba", email]);
  await page.locator('a[href="/login?from=chat"]').click();
  await expect(page).toHaveURL("/login?from=chat");
  await lang(page, "ha");
  await page.reload();
  await lang(page, "ha");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await page.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  await lang(page, "yo");
  await expect(chooser(page)).toHaveValue("Yoruba");
  await page.reload();
  await lang(page, "yo");
  expect(problems).toEqual([]);
});

test("the language still works when the browser blocks storage", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.addInitScript(() => {
    for (const name of ["localStorage", "sessionStorage"]) {
      Object.defineProperty(window, name, { get() { throw new DOMException("Blocked", "SecurityError"); } });
    }
  });
  await guest(page, testIp());
  await page.getByRole("button", { name: "Toggle light and dark theme" }).first().click();
  for (const [language, code] of spoken) {
    await chooser(page).selectOption(language);
    await lang(page, code);
  }
  await chooser(page).selectOption("Igbo");
  // It lasts through to sign-in, and a saved answer brings it back after a reload.
  await page.locator("textarea").fill("Akwukwo na-acha edo edo");
  await page.locator("textarea").press("Enter");
  await expect(page.locator('a[href="/login?from=chat"]')).toBeVisible();
  await page.reload();
  await lang(page, "ig");
  await page.locator('a[href="/signup?from=chat"]').click();
  await expect(page.locator("#language")).toBeEnabled();
  await page.locator("#language").selectOption("Yoruba");
  await lang(page, "yo");
  await page.reload();
  await expect(page.locator("#email")).toBeVisible();
  expect(problems).toEqual([]);
});

async function askGuestQuestion(page: Page, ip: string, text: string, photo = false) {
  await guest(page, ip);
  if (photo) await page.locator("input[type=file]").setInputFiles(await taggedPhoto());
  await page.locator("textarea").fill(text);
  await page.getByRole("button", { name: /send message/i }).click();
  await expect(page.getByText(/observed signs/i).first()).toBeVisible();
  return (await db.query("select m.conversation_id id from guest_slots g join messages m on m.id = g.message_id where g.network_key = $1", [networkKey(ip)])).rows[0].id as number;
}
const limit = "One free question every 24 hours. You can reopen the answer here until then.";
const alreadyAsked = /already used its free question/i;
const exists = async (id: number) => (await db.query("select 1 from conversations where id = $1", [id])).rowCount === 1;

test("two phones on one connection each get a question, and deleting does what it says", async ({ page, browser }) => {
  const refusals = async () => (await db.query("select coalesce(sum(count), 0)::int n from guest_refusals where reason = 'network'")).rows[0].n as number;
  const refusedBefore = await refusals();
  const ip = testIp();
  await page.setViewportSize({ width: 320, height: 568 });
  await guest(page, ip);
  await expect(page.getByText(limit)).toBeInViewport({ ratio: 1 });
  const id = await askGuestQuestion(page, ip, "Spots on the lower leaves", true);
  await expect(page.getByText(/You can open this chat on this device until \d{1,2}:\d\d [ap]m tomorrow\./)).toBeVisible();

  // The second phone may ask its own, and sees nothing of the first.
  const second = await (await browser.newContext({ viewport: { width: 320, height: 568 }, extraHTTPHeaders: { "x-forwarded-for": ip } })).newPage();
  await second.goto("/chat");
  await expect(second.locator("textarea")).toBeEnabled();
  expect(await second.content()).not.toContain("Spots on the lower leaves");

  await page.getByText("Sharing this phone?").click();
  await expect(page.getByText(`Chat number ${await reference(id)}.`)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  const { rows: [{ photo, file }] } = await db.query("select i.public_id photo, i.cloudinary_public_id file from message_images i join messages m on m.id = i.message_id where m.conversation_id = $1", [id]);
  expect((await page.request.get(`/api/photos/${photo}`)).status()).toBe(200);

  // Saying no changes nothing. Saying yes removes the words, photo and answer.
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("button", { name: "Delete conversation" }).click();
  expect(await exists(id)).toBe(true);
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete conversation" }).click();
  await expect(page.getByText(alreadyAsked)).toBeVisible();
  expect(await exists(id)).toBe(false);
  expect((await db.query("select 1 from assessments where conversation_id = $1", [id])).rowCount).toBe(0);
  const { access } = await import("node:fs/promises");
  await expect(access(file.replace("e2e/", ".e2e-uploads/"))).rejects.toThrow();
  // Deleting does not give this phone another question. Its place stays, with no link to the chat.
  expect((await db.query("select message_id from guest_slots where network_key = $1", [networkKey(ip)])).rows).toEqual([{ message_id: null }]);
  await page.reload();
  await expect(page.getByText(alreadyAsked)).toBeVisible();

  // Once ten have asked from this connection, the second phone is told why, even on a page opened before.
  await db.query("insert into guest_slots (network_key) select $1 from generate_series(1, 9)", [networkKey(ip)]);
  await second.locator("textarea").fill("Holes in the leaves");
  await second.getByRole("button", { name: /send message/i }).click();
  const busy = second.getByText(/Many free questions have come from your internet connection today/);
  await expect(busy).toBeVisible();
  await second.reload();
  await expect(busy).toBeVisible();
  const oldChat = second.getByRole("link", { name: "Ask us to delete an old guest chat" });
  await expect(oldChat).toBeInViewport({ ratio: 1 });
  await expect(oldChat).toHaveAttribute("href", "/contact?topic=privacy");
  expect(await second.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  // Counted once for this tab, as a total.
  await expect.poll(refusals).toBe(refusedBefore + 1);

  // A day later the connection is free again.
  await db.query("update guest_slots set created_at = now() - interval '25 hours' where network_key = $1", [networkKey(ip)]);
  await second.reload();
  await expect(second.locator("textarea")).toBeEnabled();
  await second.context().close();
});

test("closing a guest chat hides it here, and an administrator can delete it on request", async ({ page, browser }) => {
  const id = await askGuestQuestion(page, testIp(), "Holes in the young leaves");
  const held = (await page.context().cookies()).find(({ name }) => name === "farmhack-guest")!;
  await page.getByText("Sharing this phone?").click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Close on this phone" }).click();
  await expect(page.getByText(alreadyAsked)).toBeVisible();
  expect((await page.context().cookies()).some(({ name }) => name === "farmhack-guest")).toBe(false);
  await page.goBack();
  await expect(page.getByText("Holes in the young leaves")).toHaveCount(0);
  expect(await exists(id)).toBe(true);

  const admin = await (await browser.newContext()).newPage();
  await signUpAdmin(admin, { email: uniqueAdminEmail() });
  admin.on("dialog", (dialog) => dialog.accept());
  // The guest reads out the number from their chat. Spaces and small letters are fine.
  const code = (await reference(id)).toLowerCase().replace("-", "%20");
  const open = async () => { await admin.goto(`/admin/review/${code}`); await admin.getByText("Delete this guest chat").click(); };
  // A reported answer cannot be made to disappear.
  const { rows: [{ answer }] } = await db.query("select id answer from assessments where conversation_id = $1", [id]);
  await db.query("insert into answer_reports (assessment_id, source, reason) values ($1, 'report', 'harmful')", [answer]);
  await open();
  await admin.getByRole("button", { name: "Delete for good" }).click();
  await expect(admin.getByText("This chat has an open case. Close the case first.")).toBeVisible();
  expect(await exists(id)).toBe(true);
  // Staff finish with the case. One in ten answers is also picked for a routine check, so close it either way.
  await db.query(`insert into safety_reviews (assessment_id, admin_id, decision, notes, seen_report_id)
    select $1, 'test', 'approved', 'Checked', max(id) from answer_reports where assessment_id = $1`, [answer]);
  await db.query(`insert into case_updates (assessment_id, admin_id, seen_review_id, contact, visit, next_check, note)
    select $1, 'test', max(id), 'none', 'not_needed', null, 'Done' from safety_reviews where assessment_id = $1`, [answer]);
  await open();
  await admin.getByRole("button", { name: "Delete for good" }).click();
  await expect(admin).toHaveURL("/admin/dashboard");
  expect(await exists(id)).toBe(false);
  await admin.goto("/admin/activity?view=mine");
  await expect(admin.locator("main li").filter({ hasText: "Deleted a guest chat" })).toContainText("Deleted chat");

  // A farmer's own chat never offers this.
  const farmer = await (await browser.newContext()).newPage();
  await signUp(farmer, { email: uniqueEmail("own-chat") });
  await sendSymptom(farmer, "Yellow leaves");
  await admin.goto(`/admin/review/${farmer.url().split("/").at(-1)}`);
  await expect(admin.getByRole("link", { name: "Back to dashboard" }).first()).toBeVisible();
  await expect(admin.getByText("Delete this guest chat")).toHaveCount(0);

  // The old receipt opens nothing, and deleting with it is harmless.
  await page.context().addCookies([held]);
  await page.goto("/chat");
  await expect(page.locator("textarea")).toHaveCount(0);
  await Promise.all([admin, farmer].map((tab) => tab.context().close()));
});
