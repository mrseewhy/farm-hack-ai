import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import path from "node:path";
import { answerCrop, expectCleanPhoto, sendSymptom, signUp, taggedPhoto, uniqueEmail, chatNumber } from "./helpers";

/**
 * Farmer chat journeys.
 *
 * E2E_MODE replaces the Gemini call with a deterministic assessment fixture and
 * stores uploads under `.e2e-uploads`, so these tests exercise the real
 * server actions, database writes, image validation, and UI rendering without
 * spending provider quota or needing a Cloudinary account.
 */

test("a farmer can describe symptoms and receive a structured assessment", async ({
  page,
}) => {
  await signUp(page, { email: uniqueEmail("chat") });
  await sendSymptom(
    page,
    "The lower leaves are turning yellow and some have dark spots."
  );

  await expect(page.getByText(/possible causes/i).first()).toBeVisible();
  await expect(page.getByText(/suggested actions/i).first()).toBeVisible();
  await expect(page.getByText(/when to seek help/i).first()).toBeVisible();
  await expect(page.getByText(/uncertainty/i).first()).toBeVisible();

  // What was seen and why comes before what to do about it.
  const reply = await page.locator("main").innerText();
  const order = ["Observed signs", "Possible causes", "Suggested actions", "Things to check"].map((title) => reply.indexOf(title));
  expect(order).not.toContain(-1);
  expect(order).toEqual(order.toSorted((a, b) => a - b));

  // The reply must be stored, so a reload restores it rather than re-asking.
  await page.reload();
  await expect(page.getByText(/observed signs/i).first()).toBeVisible();
});

test("a farmer can attach a crop photo and get an image-aware assessment", async ({
  page,
}) => {
  await signUp(page, { email: uniqueEmail("photo") });

  await page
    .locator('input[type="file"]')
    .setInputFiles(path.join("e2e", "fixtures", "leaf.png"));
  await expect(page.getByText("leaf.png")).toBeVisible();

  await sendSymptom(page, "Yellowing on the lower leaves of my tomato plant.", "Tomato");

  // The fixture reports the attached photo as evidence in observed signs,
  // proving the upload reached the assessment path rather than being ignored.
  await expect(page.getByText(/test crop photo was attached/i)).toBeVisible();
});

test("a provider failure keeps the message and offers a retry", async ({ page }) => {
  await signUp(page, { email: uniqueEmail("retry") });

  // The marker is honoured only under E2E_MODE (see lib/e2e.ts), so this
  // exercises the real failure path: telemetry, retry-job insert, and the
  // farmer-facing queued state, without a provider outage.
  await page
    .getByPlaceholder(/describe what you see/i)
    .fill("e2e-force-provider-failure: lower leaves are turning yellow");
  await page.getByRole("button", { name: /send message/i }).click();

  await expect(
    page.getByText(/We’ll try again by about \d{1,2}:00 [ap]m/)
  ).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: /retry analysis/i })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: /retry analysis/i })).toBeVisible();
  await page.getByRole("button", { name: /retry analysis/i }).click();
  await expect(page.getByRole("button", { name: /retry analysis/i })).toBeEnabled();
});

test("after the last try, the farmer is told to ask again and Retry is gone", async ({ page }) => {
  test.skip(process.env.E2E_DISPOSABLE_DB !== "1", "Disposable local database required");
  const db = new Pool({ connectionString: process.env.DATABASE_URL });
  await signUp(page, { email: uniqueEmail("last-try") });
  await page.getByPlaceholder(/describe what you see/i).fill("e2e-force-provider-failure: brown edges");
  await page.getByRole("button", { name: /send message/i }).click();
  const retry = page.getByRole("button", { name: /retry analysis/i });
  await expect(retry).toBeVisible({ timeout: 60_000 });
  const chat = await chatNumber(page);

  // The open page still shows Retry. The server refuses, and the page catches up.
  await db.query("update messages set ai_attempts = 6 where conversation_id = $1", [chat]);
  await db.query("update assessment_jobs set status = 'dead', attempts = 5 where conversation_id = $1", [chat]);
  await db.query("update assessment_usage set attempted_at = null where message_id in (select id from messages where conversation_id = $1)", [chat]);
  await db.end();
  await retry.click();
  await expect(page.getByText("We tried several times but couldn’t answer this. Please send it again as a new question.")).toBeVisible();
  await expect(retry).toHaveCount(0);
  await page.reload();
  await expect(page.getByText(/We tried several times/)).toBeVisible();
  await expect(retry).toHaveCount(0);
});

test("empty chat fits the screen and supports a photo-only turn", async ({
  page,
}, testInfo) => {
  await signUp(page, { email: uniqueEmail("small-screen") });
  for (const [width, height] of [
    [375, 667],
    [390, 844],
    [1366, 768],
    [320, 520],
  ]) {
    await page.setViewportSize({ width, height });
    const main = page.locator("main");
    await main.evaluate((el) => {
      el.scrollTop = 0;
    });
    const bounds = await main.boundingBox();
    const heading = await page.locator("h1").boundingBox();
    const composer = await page.locator("textarea").boundingBox();
    expect(heading!.y).toBeGreaterThanOrEqual(bounds!.y);
    expect(heading!.y + heading!.height).toBeLessThanOrEqual(composer!.y);
    expect(composer!.y + composer!.height).toBeLessThan(height);
    expect(await main.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("chat-" + width + ".png") });
    await expect(main.getByText(/preliminary AI guidance/i)).toHaveCount(0);
    expect(await main.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true);
    await expect(main.getByRole("button", { name: "Photo tips" })).toBeInViewport({ ratio: 1 });
  }
  // Choosing a file skips the disabled check, so wait until the page is ready.
  await expect(page.locator("textarea")).toBeEnabled();
  await page
    .locator("input[type=file]")
    .setInputFiles(path.join("e2e", "fixtures", "leaf.png"));
  await expect(page.getByAltText("Crop photo")).toBeVisible();
  await page.getByRole("button", { name: /send message/i }).click();
  await expect(page.getByText(/test crop photo was attached/i)).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Crop photo" })).toBeVisible();
  const number = page.locator("main ol li").first().locator("span").first();
  await expect(number).toHaveText("1.");
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await number.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return new Set(Array.from(range.getClientRects(), (rect) => rect.top)).size;
    })).toBe(1);
  }
});

test("language choice survives reload and updates the document and profile controls", async ({
  page,
}) => {
  await signUp(page, { email: uniqueEmail("language") });
  await page.goto("/profile");
  for (const [language, code] of [
    ["Yoruba", "yo"],
    ["Hausa", "ha"],
    ["Igbo", "ig"],
    ["English", "en"],
  ]) {
    await page.locator("#preferred-language").selectOption(language);
    await expect(page.locator("html")).toHaveAttribute("lang", code);
    await page.reload();
    await expect(page.locator("#preferred-language")).toHaveValue(language);
    await expect(page.locator("html")).toHaveAttribute("lang", code);
    await expect(page.getByText("Download my data")).toHaveCount(
      code === "en" ? 1 : 0
    );
  }
});

test("an unusable photo alone produces a resubmission request without invented findings", async ({
  page,
}) => {
  await signUp(page, { email: uniqueEmail("tiny") });
  await page
    .locator("input[type=file]")
    .setInputFiles("evaluation/images/tiny-real.png");
  await page.getByRole("button", { name: /send message/i }).click();
  await expect(page.getByText(/there is not enough evidence/i)).toBeVisible();
  await expect(page.getByText(/clearer photo/i).first()).toBeVisible();
  await expect(page.getByText(/remove the most affected leaves/i)).toHaveCount(0);
  await page.reload();
  await expect(page.getByText(/there is not enough evidence/i)).toBeVisible();
});

test("feedback survives immediate interaction after switching chats and a reload", async ({ page }) => {
  await signUp(page, { email: uniqueEmail("feedback") });
  await sendSymptom(page, "Dark spots near the leaf edge");
  const url = page.url();
  await page.goto("/chat");
  await page.getByRole("button", { name: /dark spots near the leaf edge/i }).click();
  await page.getByRole("button", { name: /was this advice helpful/i }).click();
  await page.getByRole("button", { name: "Not sure" }).click();
  await page.locator('[id^="follow-up-observation-"]').fill("The leaves look the same today.");
  await page.getByRole("button", { name: /submit feedback/i }).click();
  await expect(page.getByText(/thank you for your feedback/i)).toBeVisible();
  await expect(page).toHaveURL(url);
  await page.reload();
  await expect(page.getByText(/thank you for your feedback/i)).toBeVisible();
  await expect(page.getByText(/was this advice helpful/i)).toHaveCount(0);
});

test("large phone photos fit the upload envelope and invalid files keep the draft", async ({ page }) => {
  const { default: sharp } = await import("sharp");
  await signUp(page, { email: uniqueEmail("phone-photo") });
  await page.setViewportSize({ width: 390, height: 844 });
  const input = page.locator("input[type=file]");
  const send = page.getByRole("button", { name: /send message/i });
  await page.locator("textarea").fill("A damaged tomato leaf");
  await input.setInputFiles("evaluation/images/fake.png");
  await send.click();
  await answerCrop(page, "Tomato");
  await expect(page.getByText(/could not open this photo/i)).toBeVisible();
  await expect(page).toHaveURL(/\/chat$/);
  await expect(page.locator("textarea")).toHaveValue("A damaged tomato leaf");
  await page.getByRole("button", { name: "Remove photo" }).click();

  const buffer = await sharp("evaluation/images/tomato-leaf-late-blight-cc0.jpg")
    .resize(1700, 1100, { fit: "contain" }).png({ compressionLevel: 0 }).toBuffer();
  expect(buffer.length).toBeGreaterThan(5 * 1024 * 1024);
  await input.setInputFiles({ name: "phone.png", mimeType: "image/png", buffer });
  await send.click();
  await expect(page.getByText(/test crop photo was attached/i)).toBeVisible();
  // Chromium may omit multipart data from Playwright's request body.
  // Verify the exact bytes received by the local storage adapter instead.
  const cropPhoto = page.getByRole("img", { name: "Crop photo", exact: true });
  const src = await cropPhoto.getAttribute("src");
  expect(src).toMatch(/^\/api\/photos\/[0-9a-f-]{36}$/);
  const stored = await (await page.request.get(src!)).body();
  expect(stored.length).toBeLessThanOrEqual(4 * 1024 * 1024);
  const metadata = await sharp(stored).metadata();
  expect(metadata.format).toBe("jpeg");
  expect(metadata.width).toBe(1200);
  await page.reload();
  await expect(cropPhoto).toHaveCount(1);
});

test("a photo's location never reaches storage, and a damaged photo keeps the draft", async ({ page }) => {
  await signUp(page, { email: uniqueEmail("private-photo") });
  const input = page.locator("input[type=file]");
  const send = page.getByRole("button", { name: /send message/i });
  const photo = await taggedPhoto();
  await page.getByRole("button", { name: "Crop", exact: true }).click();
  await page.getByRole("button", { name: "Tomato" }).click();
  await page.locator("textarea").fill("Spots on my tomato leaves");
  // Small enough to skip the browser's check, so the server must refuse it.
  await input.setInputFiles({ ...photo, buffer: photo.buffer.subarray(0, photo.buffer.length / 2) });
  await send.click();
  await expect(page.getByText(/could not open this photo/i)).toBeVisible();
  await expect(page).toHaveURL(/\/chat$/);
  await expect(page.locator("textarea")).toHaveValue("Spots on my tomato leaves");
  await page.getByRole("button", { name: "Remove photo" }).click();

  await input.setInputFiles(photo);
  await send.click();
  await expect(page.getByText(/test crop photo was attached/i)).toBeVisible();
  const src = await page.getByRole("img", { name: "Crop photo", exact: true }).getAttribute("src");
  await expectCleanPhoto(page, src!);
  expect(await page.content()).not.toContain("secret-farm-location");
});

test("signed-in chat keeps history and account controls accessible on desktop and mobile", async ({ page }) => {
  const question = "My pepper leaves are curling after three days of heavy rainfall. What should I check?";
  await signUp(page, { name: "Amina Musa", email: uniqueEmail("history") });
  await expect(page.getByRole("banner")).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Profile & settings" })).toBeVisible();
  await expect(page.getByRole("complementary").getByText("Amina Musa")).toBeVisible();
  await sendSymptom(page, question, "Pepper");
  await expect(page.getByRole("heading", { name: question })).toBeVisible();
  await expect(page.getByRole("banner")).toHaveCount(1);
  const saved = page.url();
  await page.setViewportSize({ width: 390, height: 844 });
  const history = page.getByRole("button", { name: "Your conversations" });
  await expect(page.getByRole("banner").getByRole("button", { name: "Your conversations" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send message" })).toBeInViewport();
  await history.click();
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByRole("link", { name: "Profile & settings" })).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Sign out" })).toBeVisible();
  await expect(drawer.getByRole("button", { name: /My pepper leaves/ })).toHaveAttribute("aria-current", "page");
  await drawer.getByRole("button", { name: "New chat" }).click();
  await expect(page).toHaveURL("/chat");
  await expect(drawer).not.toBeVisible();
  await expect(page.getByRole("button", { name: "Photo tips" })).toBeInViewport();
  await history.click();
  await drawer.getByRole("button", { name: /My pepper leaves/ }).click();
  await expect(page).toHaveURL(saved);
  await expect(page.getByText("Suggested actions")).toBeInViewport();
  await expect(page.getByRole("textbox", { name: "Message" })).toBeEditable();
  await expect(page.getByRole("contentinfo")).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
