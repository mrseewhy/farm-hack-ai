import { expect, test, type Page } from "@playwright/test";
import { Pool } from "pg";
import { signUp, signUpAdmin, uniqueEmail, uniqueAdminEmail } from "./helpers";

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
  await page.getByRole("button", { name: "Add farmer" }).click();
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
    for (const name of ["Crop guidance", "Farmers", "Review queue", "AI health", "Dashboard"]) {
      await visit(page, name);
      const target = name === "Review queue" ? "#review-queue h2" : name === "AI health" ? "#ai-health h2" : "main h1";
      if (target === "main h1") await expect(page.locator(target)).toHaveText(name);
      await expect(page.locator(target)).toBeInViewport();
    }
  });
}

test("guidance changes update the library without a second action or manual reload", async ({ page }) => {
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
    Crop: "Test crop", Problem: problem, Signs: "Spots", "Distinguishing questions": "When?",
    "Approved actions": "Inspect leaves", "Source publisher": "Fixture", "Source title": "Test source",
    "Source URL": "https://example.com/guide", "Source access date": "2025-01-01", "Source terms / licence": "Test",
  })) {
    await editor.getByLabel(name, { exact: true }).fill(value);
  }
  await editor.getByRole("button", { name: "Create article" }).click();
  await expect(card).toContainText("Draft");
  await card.getByRole("button", { name: "Edit" }).click();
  await editor.getByLabel("Signs", { exact: true }).fill("Small brown spots");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(card).toContainText("Small brown spots");
  await card.getByRole("button", { name: "Send to review" }).click();
  await expect(card).toContainText("In review");
  await card.getByRole("button", { name: "Publish" }).click();
  await editor.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(card).toContainText("Published");
  expect(actions).toHaveLength(4);
});
