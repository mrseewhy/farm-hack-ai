import { test, expect } from "@playwright/test";
import {
  sendSymptom,
  signUp,
  signUpAdmin,
  uniqueAdminEmail,
  uniqueEmail,
} from "./helpers";

/**
 * Admin journey: a farmer creates a flagged assessment, an admin sees it in the
 * review queue, opens the conversation, and records a human safety review.
 *
 * Two isolated browser contexts are used so the admin session never mixes with
 * the farmer session.
 */
test("an admin can review a farmer's flagged assessment", async ({ browser }) => {
  const farmerContext = await browser.newContext();
  const farmerPage = await farmerContext.newPage();

  await signUp(farmerPage, { email: uniqueEmail("farmer") });
  await sendSymptom(
    farmerPage,
    "Lower leaves are turning yellow and curling, and the spots are spreading."
  );

  await expect(farmerPage).toHaveURL(/\/chat\/\d+/);
  const conversationId = farmerPage.url().match(/\/chat\/(\d+)/)?.[1];
  expect(conversationId).toBeTruthy();

  const adminContext = await browser.newContext();
  const adminPage = await adminContext.newPage();

  await signUpAdmin(adminPage, { email: uniqueAdminEmail() });
  await expect(adminPage).toHaveURL(/\/admin\/dashboard/);
  await expect(adminPage.getByText(/review queue/i).first()).toBeVisible();
  await expect(adminPage.getByText(/farmhack ai \/ admin/i)).toBeVisible();

  // Open the exact conversation the farmer just created.
  await adminPage.getByRole("link", { name: new RegExp(`Conversation #${conversationId} ·`) }).first().click();
  await expect(adminPage).toHaveURL(new RegExp(`/admin/review/${conversationId}[?]assessmentId=[0-9]+`));
  await expect(adminPage.getByRole("heading", { name: `Conversation #${conversationId}`, exact: true })).toBeVisible();
  await expect(adminPage.getByText(/crop assessment/i)).toBeVisible();

  // The human-review loop must persist a decision and show it back.
  await adminPage.getByLabel("Decision").selectOption("needs_follow_up");
  await adminPage
    .getByLabel("Notes")
    .fill("E2E review: uncertainty is appropriate, action list is safe.");
  await adminPage.getByRole("button", { name: /save review/i }).click();

  await expect(adminPage.getByText(/review saved/i)).toBeVisible();
  await expect(adminPage.getByRole("listitem").getByText("Needs follow-up", { exact: true }).first()).toBeVisible();

  for (const decision of ["unsafe", "needs_follow_up", "approved"]) {
    await adminPage.getByLabel("Decision").selectOption(decision);
    await adminPage.getByLabel("Notes").fill("Check withdrawal status " + decision);
    await adminPage.getByRole("button", { name: /save review/i }).click();
    // The draft in the textarea can match the note before the review is saved.
    await expect(adminPage.getByLabel("Notes")).toHaveValue("");
    await expect(adminPage.getByRole("status").filter({ hasText: "Review saved." })).toBeVisible();
    await expect(
      adminPage.getByText("Check withdrawal status " + decision)
    ).toBeVisible();
    await farmerPage.reload();
    const action = farmerPage.getByText(/remove the most affected leaves/i);
    if (decision === "approved") {
      await expect(action).toBeVisible();
    } else {
      await expect(farmerPage.getByText(/advice has been withdrawn/i)).toBeVisible();
      await expect(action).toHaveCount(0);
      await farmerPage.goto("/profile");
      const download = farmerPage.waitForEvent("download");
      await farmerPage.getByRole("button", { name: /download my data/i }).click();
      let exported = "";
      for await (const chunk of await (await download).createReadStream())
        exported += chunk;
      expect(exported).not.toMatch(/remove the most affected leaves/i);
      expect(exported).toContain("withdrawn");
      await farmerPage.goto("/chat/" + conversationId);
    }
  }

  await adminPage.getByRole("link", { name: "Back to dashboard" }).first().click();
  const report = adminPage.getByRole("link", { name: new RegExp(`Conversation #${conversationId} ·`) });
  await expect(adminPage.getByRole("heading", { name: "Review queue" })).toBeVisible();
  await expect(report).toHaveCount(0);
  await adminPage.getByRole("link", { name: "History", exact: true }).click();
  await expect(report).toContainText("Approved");

  await farmerContext.close();
  await adminContext.close();
});

test("admin navigation, dashboard and guidance editor fit narrow screens", async ({ page }) => {
  await signUpAdmin(page, { name: "Amina Musa", email: uniqueAdminEmail() });
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await expect(page.getByRole("banner")).toHaveCount(1);
  await expect(page.getByRole("contentinfo")).toContainText("FarmHack AI");
  await expect(page.getByRole("complementary").getByText("Amina Musa")).toBeVisible();
  for (const [width, height] of [[1440, 1200], [1024, 768], [768, 1024], [390, 844], [320, 568]]) {
    await page.setViewportSize({ width, height });
    const layout = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      height: document.documentElement.scrollHeight,
      footer: document.querySelector("footer")!.getBoundingClientRect().bottom + window.scrollY,
    }));
    expect(layout.width).toBeLessThanOrEqual(width);
    expect(layout.footer).toBeGreaterThanOrEqual(height - 1);
    expect(Math.abs(layout.height - layout.footer)).toBeLessThan(1);
  }

  await page.getByRole("link", { name: "History", exact: true }).click();
  await expect(page.getByRole("link", { name: "History", exact: true })).toHaveAttribute("aria-current", "page");
  await page.getByRole("link", { name: "Pending", exact: true }).click();
  await expect(page.getByRole("link", { name: "Pending", exact: true })).toHaveAttribute("aria-current", "page");
  const menu = page.getByRole("button", { name: "Open admin navigation" });
  await menu.click();
  const drawer = page.getByRole("dialog");
  await drawer.getByRole("link", { name: "Crop guidance" }).click();
  await expect(page.getByRole("heading", { name: "Crop guidance" })).toBeVisible();
  await expect(drawer).toHaveCount(0);
  await page.getByRole("button", { name: "Create guidance article" }).click();
  await expect(drawer.getByLabel("Crop", { exact: true })).toBeEditable();
  await drawer.getByRole("button", { name: "Cancel" }).click();
  await menu.click();
  await drawer.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/admin/dashboard");
  await expect(page).toHaveURL(/\/login/);
});
