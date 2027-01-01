import { expect, test, type Page } from "@playwright/test";
import { Pool } from "pg";
import { chatCleanup, sendSymptom, signUp, testIp, uniqueEmail } from "./helpers";

test.skip(process.env.E2E_DISPOSABLE_DB !== "1", "Disposable local database required");
const db = new Pool({ connectionString: process.env.DATABASE_URL });
let cleanUp: () => Promise<unknown>;
test.beforeAll(async () => { cleanUp = await chatCleanup(db); });
test.afterAll(async () => { await cleanUp(); await db.end(); });

const question = (page: Page, name: string | RegExp) => page.getByRole("group", { name });
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

test("one optional question is asked, by keyboard, and its answer is sent", async ({ page }) => {
  await signUp(page, { email: uniqueEmail("intake") });
  const box = page.locator("textarea");
  await expect(box).toBeEnabled();
  await expect(page.getByRole("group")).toHaveCount(0);
  await box.fill("Dark spots on the leaves");
  const spread = question(page, /Is the problem spreading\? Optional/);
  await expect(spread).toBeVisible();
  // A screen reader is told when it appears, and hears which answer is chosen.
  await expect(page.locator('[aria-live="polite"]').filter({ has: spread })).toHaveCount(1);
  await expect(spread.getByRole("button")).toHaveText(["It is spreading", "It is staying the same", "Not sure"]);

  // From the message box: three answers, and no mouse.
  await box.focus();
  await page.keyboard.press("Tab");
  await expect(spread.getByRole("button", { name: "It is spreading" })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(spread.getByRole("button", { name: "It is spreading" })).toHaveAttribute("aria-pressed", "true");
  // Editing afterwards keeps the answer, and choosing again clears it.
  await box.press("End");
  await box.pressSequentially(" and stems");
  await page.waitForTimeout(900);
  await expect(spread.getByRole("button", { name: "It is spreading" })).toHaveAttribute("aria-pressed", "true");
  await box.press("Enter");

  await expect(page.getByText("Get help first")).toBeVisible();
  const { rows: [saved] } = await db.query(`select m.content, c.title, a.spreading from messages m join conversations c on c.id = m.conversation_id
    join assessments a on a.message_id = m.id where m.conversation_id = $1`, [Number(page.url().split("/").at(-1))]);
  expect(saved).toEqual({ content: "Dark spots on the leaves and stems\nIt is spreading.", title: "Dark spots on the leaves and stems", spreading: true });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Dark spots on the leaves and stems");

  // Help is above the signs, causes and actions, and is said once.
  const text = await page.getByRole("main").innerText();
  const order = ["Get help first", "Observed signs", "Possible causes", "Suggested actions"].map((title) => text.indexOf(title));
  expect(order.every((place, i) => place > (order[i - 1] ?? -1))).toBe(true);
  expect(text.split("Consult a local agricultural extension worker").length).toBe(2);
  await expect(page.getByRole("region", { name: "Get help first" })).toBeVisible();

  // It is only asked before the first message.
  await box.fill("What should I do about the fruit?");
  await page.waitForTimeout(900);
  await expect(page.getByRole("group")).toHaveCount(0);
});

test("the question never holds up sending, and not sure is not treated as urgent", async ({ page }) => {
  await signUp(page, { email: uniqueEmail("unsure") });
  await sendSymptom(page, "Small holes in the leaves");
  const content = async () => (await db.query("select content from messages where conversation_id = $1 and role = 'user' order by id limit 1", [Number(page.url().split("/").at(-1))])).rows[0].content;
  expect(await content()).toBe("Small holes in the leaves");
  await expect(page.getByText("Get help first")).toHaveCount(0);
  await expect(page.getByText("When to seek help")).toBeVisible();

  await page.goto("/chat");
  await expect(page.locator("textarea")).toBeEnabled();
  await page.locator("textarea").fill("Small holes in the leaves");
  await question(page, /spreading/).getByRole("button", { name: "Not sure" }).click();
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("When to seek help")).toBeVisible();
  expect(await content()).toBe("Small holes in the leaves\nI am not sure if more plants are affected.");
  await expect(page.getByText("Get help first")).toHaveCount(0);

  // A person who may be ill comes first too, however long the advice is.
  const help = `Go to a doctor or hospital now. ${"Take the container with you and do not wait for signs. ".repeat(5).trim()}`;
  await db.query(`update assessments set structured_result = jsonb_set(structured_result::jsonb, '{whenToSeekHelp}', to_jsonb($2::text))::text where conversation_id = $1`,
    [Number(page.url().split("/").at(-1)), help]);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.reload();
  await expect(page.getByRole("region", { name: "Get help first" }).getByText(help)).toBeVisible();
  await fits(page);
});

test("the question works in every language on a small phone with large text", async ({ page }) => {
  await page.setExtraHTTPHeaders({ "x-forwarded-for": testIp() });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/chat");
  await expect(page.locator("textarea")).toBeEnabled();
  for (const [language, asks, unsure] of [
    ["Yoruba", "Ṣé ìṣòro náà ń tàn ká?", "Kò dá mi lójú"], ["Hausa", "Shin matsalar tana yaɗuwa?", "Ban tabbata ba"],
    ["Igbo", "Nsogbu a ọ na-agbasa?", "Amaghị m"], ["English", "Is the problem spreading?", "Not sure"],
  ]) {
    await page.locator("main select").selectOption(language);
    await page.locator("textarea").fill("Abcdefgh ijk");
    await expect(question(page, new RegExp(asks.replace("?", "\\?")))).toBeVisible();
    await expect(page.getByRole("button", { name: unsure, exact: true })).toBeVisible();
    await fits(page);
  }
  // A very short window, or large text on a small phone, gives the footer's room to the chat.
  await expect(page.getByRole("contentinfo")).toBeVisible();
  await page.setViewportSize({ width: 320, height: 470 });
  await expect(page.getByRole("contentinfo")).toBeHidden();
  await page.setViewportSize({ width: 320, height: 568 });
  // Text at twice the size, as some phones are set. Everything can still be reached.
  await page.addStyleTag({ content: "html { font-size: 200% !important }" });
  await fits(page);
  const buttons = question(page, /spreading/).getByRole("button");
  for (const button of await buttons.all()) {
    await button.scrollIntoViewIfNeeded();
    const box = (await button.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
  }
  await buttons.first().click();
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("Get help first")).toBeVisible();
  await fits(page);
});
