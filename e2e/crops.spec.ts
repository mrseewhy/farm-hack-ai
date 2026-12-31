import { expect, test } from "@playwright/test";
import { Pool } from "pg";
import { answerCrop, sendSymptom, signUp, uniqueEmail } from "./helpers";

const db = new Pool({ connectionString: process.env.DATABASE_URL });
test.afterAll(() => db.end());

test("a typed crop is confirmed, can change in a follow-up and can be corrected", async ({ page }) => {
  await signUp(page, { email: uniqueEmail("crops") });
  const send = page.getByRole("button", { name: /send message/i });
  const question = page.getByRole("group", { name: "Which plant is it?" });
  const replies = page.getByText(/observed signs/i);

  // Typed with no selection: nothing is sent until the grower confirms.
  await page.locator("textarea").fill("my tomatoes have yellow leaves");
  await page.locator("textarea").press("Enter");
  await expect(question).toBeFocused();
  await expect(page).toHaveURL(/\/chat$/);
  await answerCrop(page, "Tomato");
  await expect(replies).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Tomato", exact: true })).toBeVisible();

  // Another crop in a follow-up is asked about, then used.
  await page.locator("textarea").fill("Now my pepper is wilting");
  await send.click();
  await answerCrop(page, "Pepper");
  await expect(replies).toHaveCount(2);

  // Correct it without typing a crop. The choice survives a reload.
  await page.getByRole("button", { name: "Pepper", exact: true }).click();
  await page.getByRole("button", { name: "Maize", exact: true }).click();
  await page.locator("textarea").fill("It is spreading");
  await send.click();
  await expect(replies).toHaveCount(3);
  await page.reload();
  await expect(page.getByRole("button", { name: "Maize", exact: true })).toBeVisible();

  const id = Number(new URL(page.url()).pathname.split("/").pop());
  const { rows } = await db.query("select role, crop from messages where conversation_id=$1 order by id", [id]);
  expect(rows.map(({ role, crop }) => `${role}:${crop}`)).toEqual([
    "user:tomato", "assistant:tomato", "user:pepper", "assistant:pepper", "user:maize", "assistant:maize",
  ]);
});

test("a declined crop is not asked about again, and the small screen still fits", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 });
  await signUp(page, { email: uniqueEmail("crop-declined") });
  await sendSymptom(page, "The weeds near my tomatoes are yellow", "Other / not sure");
  await expect(page.getByRole("button", { name: "Crop", exact: true })).toBeVisible();
  await page.locator("textarea").fill("The tomatoes look fine");
  await page.getByRole("button", { name: /send message/i }).click();
  await expect(page.getByText(/observed signs/i)).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
