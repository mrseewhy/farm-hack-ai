import { expect, test } from "@playwright/test";
import { sendSymptom, signUp, signUpAdmin, uniqueAdminEmail, uniqueEmail } from "./helpers";

test("profile shows the account and returns to the active chat at phone width", async ({ page }) => {
  const email = uniqueEmail("profile");
  await signUp(page, { email, name: "Amina Musa" });
  await sendSymptom(page, "My tomato leaves are yellow.", "Tomato");
  const chat = page.url();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Your conversations" }).click();
  await page.getByRole("dialog").getByRole("link", { name: "Profile & settings" }).click();
  await expect(page.locator("main h1")).toHaveText("Profile & settings");
  await expect(page.getByRole("banner")).toHaveCount(1);
  await expect(page.getByText("Amina Musa", { exact: true })).toBeVisible();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "/privacy");
  for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1440, 1200]]) {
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
  await page.getByRole("link", { name: "Back to your chat" }).click();
  await expect(page).toHaveURL(chat);
  await expect(page.getByText("Observed signs", { exact: true })).toBeVisible();
});

test("profile password change clears both fields and revokes other sessions", async ({ page, browser }) => {
  const email = uniqueEmail("password");
  const password = "Profile-test-original";
  const next = "Profile-test-updated";
  await signUp(page, { email, password });
  const other = await browser.newPage();
  await other.goto("/login");
  await expect(other.getByRole("button", { name: "Sign in" })).toBeEnabled();
  await other.getByLabel("Email address").fill(email);
  await other.getByLabel("Password", { exact: true }).fill(password);
  await other.getByRole("button", { name: "Sign in" }).click();
  await expect(other).toHaveURL("/chat");

  await page.goto("/profile");
  const current = page.getByLabel("Current password", { exact: true });
  const replacement = page.getByLabel("New password", { exact: true });
  const submit = page.getByRole("button", { name: "Update password" });
  await expect(submit).toBeEnabled();
  await expect(replacement).toHaveAttribute("minlength", "8");
  await current.fill("Incorrect-password");
  await replacement.fill(next);
  await page.locator('button[aria-controls="new-password"]').click();
  await expect(replacement).toHaveAttribute("type", "text");
  await expect(current).toHaveAttribute("type", "password");
  await submit.click();
  await expect(page.locator("form").getByRole("alert")).toBeVisible();
  await current.fill(password);
  await submit.click();
  await expect(page.locator("form").getByRole("status")).toHaveText("Password updated.");
  await expect(current).toHaveValue("");
  await expect(replacement).toHaveValue("");
  await expect(replacement).toHaveAttribute("type", "password");
  await page.reload();
  await expect(page).toHaveURL("/profile");
  await other.goto("/profile");
  await expect(other).toHaveURL("/login");
  await expect(other.getByRole("button", { name: "Sign in" })).toBeEnabled();
  await other.getByLabel("Email address").fill(email);
  await other.getByLabel("Password", { exact: true }).fill(next);
  await other.getByRole("button", { name: "Sign in" }).click();
  await expect(other).toHaveURL("/chat");
  await other.close();
});

test("administrator profile returns to the dashboard", async ({ page }) => {
  await signUpAdmin(page, { email: uniqueAdminEmail() });
  await page.goto("/profile?chat=10");
  await page.getByRole("link", { name: "Back to dashboard" }).click();
  await expect(page).toHaveURL("/admin/dashboard");
});
