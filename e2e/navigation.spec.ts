import { expect, test, type Page } from "@playwright/test";
import { Pool } from "pg";
import { enterCode, setUpSecondStep, signUp, signUpAdmin, uniqueEmail, uniqueAdminEmail } from "./helpers";

const disposable = process.env.E2E_DISPOSABLE_DB === "1" && !process.env.E2E_BASE_URL &&
  ["localhost", "127.0.0.1", "[::1]"].includes(new URL(process.env.DATABASE_URL ?? "http://invalid").hostname);

const sidebar = (page: Page) => page.getByRole("navigation", { name: "Admin navigation" });
const link = (page: Page, name: string) => sidebar(page).getByRole("link", { name, exact: true });

async function visit(page: Page, name: string) {
  const menu = page.getByRole("button", { name: "Open admin navigation" });
  if (await menu.isVisible()) await menu.click();
  await link(page, name).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

test("leaving a slow guidance request keeps the latest destination and its controls", async ({ page }) => {
  await signUpAdmin(page, { email: uniqueAdminEmail() });
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const reads: string[] = [];
  await page.route("**/admin/guidance*", async route => {
    reads.push(route.request().method());
    await gate;
    await route.continue();
  });
  try {
    await visit(page, "Crop guidance");
    await expect.poll(() => reads.length).toBeGreaterThan(0);
    await expect(link(page, "Crop guidance").getByRole("status")).toBeVisible();
    await visit(page, "Farmers");
    await expect(page).toHaveURL("/admin/farmers");
  } finally {
    release();
  }
  await expect(page).toHaveURL("/admin/farmers");
  await visit(page, "Crop guidance");
  await expect(page.getByRole("heading", { name: "Reference library" })).toBeVisible();
  await visit(page, "Farmers");
  await page.getByRole("button", { name: "Invite farmer" }).click();
  await expect(page.getByRole("dialog").getByLabel("Full name")).toBeEditable();
  await expect(page).toHaveURL("/admin/farmers");
  expect(reads).not.toContain("POST");
});

for (const role of ["admin", "manager"]) {
  test(role + " navigation follows pages, sections and browser history", async ({ page }) => {
    const admin = role === "admin";
    if (admin) {
      await signUpAdmin(page, { email: uniqueAdminEmail() });
    } else {
      test.skip(!disposable, "Disposable database required");
      const email = uniqueEmail("manager-nav");
      await signUp(page, { email });
      const db = new Pool({ connectionString: process.env.DATABASE_URL });
      try {
        await db.query('update "user" set role=$1 where email=$2', ["manager", email]);
      } finally {
        await db.end();
      }
      await page.goto("/admin/dashboard");
      await setUpSecondStep(page, email, "Vunata-e2e-2026");
    }

    const active = sidebar(page).locator("[aria-current]");
    await expect(active).toHaveText("Dashboard");
    await expect(link(page, "Admins")).toHaveCount(admin ? 1 : 0);
    for (const name of ["Farmers", ...(admin ? ["Admins"] : []), "Activity", "Enquiries", "Crop guidance"]) {
      await visit(page, name);
      const title = !admin && name === "Activity" ? "My activity" : name;
      await expect(page.getByRole("heading", { level: 1, name: title, exact: true })).toBeVisible();
      await expect(active).toHaveText(name);
    }

    // A cross-page fragment must wait for the dashboard sections to stream in.
    await visit(page, "AI health");
    await expect(page.locator("#ai-health h2")).toBeInViewport();
    await expect(active).toHaveText("AI health");
    await visit(page, "Crop guidance");
    await expect(page.locator("main h1")).toHaveText("Crop guidance");
    await visit(page, "Review queue");
    await expect(active).toHaveText("Review queue");
    await expect(page.locator("#review-queue h2")).toBeInViewport();
    await page.getByRole("link", { name: "History", exact: true }).click();
    await expect(page).toHaveURL("/admin/dashboard?queue=history#review-queue");
    await visit(page, "AI health");
    await expect(page.locator("#ai-health h2")).toBeInViewport();
    await expect(active).toHaveText("AI health");
    await page.goBack();
    await expect(active).toHaveText("Review queue");
    await page.goForward();
    await expect(active).toHaveText("AI health");
    await visit(page, "Dashboard");
    await expect(page.locator("main h1")).toBeInViewport();
    await expect(active).toHaveText("Dashboard");

    await page.setViewportSize({ width: 390, height: 844 });
    for (const name of ["Crop guidance", "AI health", "Farmers", "Review queue", "AI health", "Dashboard"]) {
      await visit(page, name);
      const target = name === "Review queue" ? "#review-queue h2" : name === "AI health" ? "#ai-health h2" : "main h1";
      if (target === "main h1") await expect(page.locator(target)).toHaveText(name);
      await expect(page.locator(target)).toBeInViewport();
    }
  });
}

test("guidance changes update the library without a second action or manual reload", async ({ page, browser }) => {
  test.skip(!disposable, "Disposable local database required");
  await signUpAdmin(page, { email: uniqueAdminEmail() });
  const actions: string[] = [];
  page.on("request", request => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/admin/guidance") {
      actions.push(request.method());
    }
  });
  await visit(page, "Crop guidance");
  const problem = "Library test " + Date.now();
  const editor = page.getByRole("dialog");
  const card = page.locator('[data-slot="card"]').filter({ hasText: problem });
  await page.getByRole("button", { name: "Create guidance article" }).click();
  for (const [name, value] of Object.entries({
    Problem: problem, Signs: "Spots", "Distinguishing questions": "When?",
    "Approved actions": "Inspect leaves", "Source publisher": "Fixture", "Source title": "Test source",
    "Source URL": "https://example.com/guide", "Source access date": "2025-01-01", "Source terms / licence": "Test",
  })) {
    await editor.getByLabel(name, { exact: true }).fill(value);
  }
  await editor.getByLabel("Crop", { exact: true }).selectOption("pepper");
  await editor.getByRole("button", { name: "Create article" }).click();
  await expect(card).toContainText("Draft");
  await card.getByRole("button", { name: "Edit" }).click();
  await editor.getByLabel("Signs", { exact: true }).fill("Small brown spots");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(card).toContainText("Small brown spots");
  await card.getByRole("button", { name: "Send to review" }).click();
  await expect(card).toContainText("In review");
  expect(actions).toHaveLength(3);
  const colleague = await (await browser.newContext()).newPage();
  await signUpAdmin(colleague, { email: uniqueAdminEmail() });
  await colleague.goto("/admin/guidance");
  const theirs = colleague.locator('[data-slot="card"]').filter({ hasText: problem });
  await theirs.getByRole("button", { name: "Publish" }).click();
  await colleague.getByRole("dialog").getByRole("button", { name: "Publish", exact: true }).click();
  await expect(theirs).toContainText("Published");
  await colleague.context().close();
});

test("staff sign-in shows progress until the dashboard opens directly", async ({ page }) => {
  const email = uniqueAdminEmail();
  const password = "Dashboard-e2e-2026";
  await signUpAdmin(page, { email, password });
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/login");
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: "reduce" });

  const submit = page.locator('form button[type="submit"]');
  const status = page.locator("form").getByRole("status");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  const requests: string[] = [];
  page.on("request", request => requests.push(new URL(request.url()).pathname));
  let authenticate!: () => void;
  const credentials = new Promise<void>(resolve => { authenticate = resolve; });
  await page.route("**/api/auth/sign-in/email", async route => {
    await credentials;
    await route.continue();
  });
  // Watch the outgoing page before navigation starts. Playwright locators
  // would otherwise wait until the new document has replaced the login form.
  const progress: string[] = [];
  await page.exposeFunction("recordProgress", (text: string) => progress.push(text));
  await page.evaluate(() => {
    const record = (window as Window & { recordProgress?: (text: string) => void }).recordProgress;
    new MutationObserver(() => {
      const message = document.querySelector('form button[aria-busy="true"]')?.textContent;
      if (message && document.documentElement.scrollWidth <= innerWidth) {
        record?.(message);
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  try {
    await submit.click();
    await expect(status).toHaveText("Signing in…");
    await expect(submit).toBeDisabled();
    await expect(submit.locator("svg")).toBeVisible();
  } finally {
    authenticate();
  }
  await enterCode(page, email);
  await expect(page).toHaveURL("/admin/dashboard");
  await expect(page.getByRole("heading", { name: "Review queue" })).toBeVisible();
  await expect(page.locator("main [role=alert]")).toHaveCount(0);
  await expect(page.getByText("Loading dashboard…")).toHaveCount(0);
  expect(progress).toContain("Loading dashboard…");
  expect(requests.filter(path => path === "/api/auth/sign-in/email")).toHaveLength(1);
  expect(requests).not.toContain("/redirect");
});
