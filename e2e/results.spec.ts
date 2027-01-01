import { expect, test } from "@playwright/test";
import { Pool } from "pg";
import { chatCleanup, sendSymptom, signUp, signUpAdmin, uniqueAdminEmail, uniqueEmail } from "./helpers";

test("staff read results on a phone, and an administrator records what the service cost", async ({ page, browser }) => {
  test.skip(process.env.E2E_DISPOSABLE_DB !== "1", "Disposable local database required");
  const db = new Pool({ connectionString: process.env.DATABASE_URL });
  const clean = await chatCleanup(db);
  const note = `Reviewer, week ${Date.now()}`;
  try {
    await page.goto("/admin/results");
    await expect(page).toHaveURL("/login");
    await signUp(page, { email: uniqueEmail("results") });
    await sendSymptom(page, "Private words about my neighbour");
    await page.goto("/admin/results");
    await expect(page).toHaveURL("/chat");

    const admin = await (await browser.newContext({ viewport: { width: 320, height: 568 } })).newPage();
    await signUpAdmin(admin, { email: uniqueAdminEmail() });
    await admin.getByRole("button", { name: "Open admin navigation" }).click();
    await admin.getByRole("dialog").getByRole("link", { name: "Results" }).click();
    await expect(admin.getByRole("heading", { level: 1, name: "Results" })).toBeVisible();
    await expect(admin.getByRole("region", { name: "First answers and access" })).toContainText(/First questions answered/);
    await expect(admin.getByRole("row", { name: /Account English/ })).toBeVisible();
    await expect(admin.locator("main")).not.toContainText("neighbour");
    expect(await admin.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

    const cost = admin.getByRole("region", { name: "Cost" });
    await expect(cost).toContainText("Nothing is entered for staff time");
    await cost.getByText("Costs entered").click();
    await cost.getByLabel("Amount in naira").fill("12500");
    await cost.getByLabel("Staff minutes (optional)").fill("60");
    await cost.getByLabel("Note (no names of farmers)").fill(note);
    await cost.getByRole("button", { name: "Add cost" }).click();
    await expect(cost.getByRole("status")).toHaveText("Cost added.");
    await expect(cost).not.toContainText("Nothing is entered for staff time");
    await expect(cost.getByLabel("Amount in naira")).toHaveValue("");
    const entry = cost.getByRole("listitem").filter({ hasText: note });
    await expect(entry).toContainText("₦12,500");
    await admin.getByRole("link", { name: "30 days" }).click();
    await expect(admin).toHaveURL("/admin/results?days=30");
    await expect(admin.getByRole("link", { name: "30 days" })).toHaveAttribute("aria-current", "page");
    admin.once("dialog", (dialog) => dialog.accept());
    await entry.getByRole("button", { name: /^Delete Staff time/ }).click();
    await expect(entry).toHaveCount(0);
    await admin.context().close();
  } finally {
    await db.query("delete from service_costs where note = $1", [note]);
    await clean();
    await db.end();
  }
});
