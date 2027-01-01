import { expect, test, type Page } from "@playwright/test";
import { sendSymptom, signUp, signUpAdmin, uniqueAdminEmail, uniqueEmail, chatNumber, reference } from "./helpers";

const advice = /remove the most affected leaves/i;

async function exported(page: Page) {
  await page.goto("/profile");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /download my data/i }).click();
  let text = "";
  for await (const chunk of await (await download).createReadStream()) text += chunk;
  return text;
}

test("staff replace unsafe advice with a correction, and a second person restores it", async ({ page, browser }) => {
  await signUp(page, { email: uniqueEmail("corrected") });
  await sendSymptom(page, "Lower leaves are curling at the edges");
  const chat = page.url();
  const called = await reference(await chatNumber(page));
  await page.getByRole("button", { name: /was this advice helpful/i }).click();
  await page.getByRole("button", { name: "Did not help" }).click();
  await page.getByLabel(/what did you observe|what happened|observ/i).fill("The new leaves curl too.");
  await page.getByRole("button", { name: /submit feedback/i }).click();
  await expect(page.getByText(/thank you for your feedback/i)).toBeVisible();

  const stamp = Date.now();
  const [ada, bola] = await Promise.all([`Ada ${stamp}`, `Bola ${stamp}`].map(async (name) => {
    const tab = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await signUpAdmin(tab, { email: uniqueAdminEmail(), name });
    await tab.goto("/admin/dashboard");
    await tab.getByRole("link", { name: new RegExp(`Conversation ${called} ·`) }).click();
    await expect(tab.getByLabel("Decision")).toBeVisible();
    return tab;
  }));
  const save = async (tab: Page, decision: string, notes: string) => {
    await tab.getByLabel("Decision").selectOption(decision);
    await tab.getByLabel("Private notes").fill(notes);
    await tab.getByRole("button", { name: "Save review" }).click();
  };
  const saved = (tab: Page) => expect(tab.getByRole("status").filter({ hasText: "Review saved." })).toBeVisible();
  const card = ada.locator('[data-slot="card"]').filter({ hasText: "Feedback from the farmer" });
  await expect(card).toContainText("The advice did not help");
  await expect(card).toContainText("The new leaves curl too.");

  await ada.getByLabel("Decision").selectOption("unsafe");
  await expect(ada.getByText("Write it in English.")).toBeVisible();
  await ada.getByLabel("Correction for the farmer").fill("Leave the leaves on.\nCall your extension worker.");
  await save(ada, "unsafe", "Private: the leaves were healthy");
  await saved(ada);
  expect(await ada.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  // Bola's page is out of date, so an approval there is refused and kept.
  await save(bola, "approved", "Looks fine to me");
  await expect(bola.getByRole("alert").filter({ hasText: "A newer decision was saved" })).toBeVisible();
  await expect(bola.getByLabel("Private notes")).toHaveValue("Looks fine to me");
  await expect(bola.getByText("Private: the leaves were healthy")).toBeVisible();

  await page.setViewportSize({ width: 320, height: 680 });
  await page.reload();
  await expect(page.getByText(/advice has been withdrawn/i)).toBeVisible();
  const correction = page.getByRole("heading", { name: "Correction from the Vunata team" }).locator("..");
  await expect(correction).toContainText("Leave the leaves on.");
  await expect(page.getByText(advice)).toHaveCount(0);
  expect(await page.content()).not.toContain("the leaves were healthy");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  const file = await exported(page);
  expect(file).toContain("Leave the leaves on.");
  expect(file).not.toMatch(advice);
  expect(file).not.toContain("the leaves were healthy");

  // Whoever asks cannot also approve.
  await save(ada, "reinstate_requested", "I was wrong about the photo");
  await saved(ada);
  await expect(ada.getByText("Another staff member must approve it.")).toBeVisible();
  await expect(ada.getByLabel("Decision").locator("option[value=approved]")).toHaveCount(0);
  await page.goto(chat);
  await expect(page.getByText(/advice has been withdrawn/i)).toBeVisible();

  await bola.goto("/admin/dashboard");
  const row = bola.getByRole("link", { name: new RegExp(`Conversation ${called} ·`) });
  await expect(row).toContainText("Asked to restore withdrawn advice");
  await row.click();
  await expect(bola.getByText("A colleague asked to restore this advice.")).toBeVisible();
  await save(bola, "approved", "Checked against the photo");
  await saved(bola);
  await page.reload();
  await expect(page.getByText(advice)).toBeVisible();
  await expect(correction).toHaveCount(0);

  await Promise.all([ada.context().close(), bola.context().close()]);
});
