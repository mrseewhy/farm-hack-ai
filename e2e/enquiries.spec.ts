import { expect, test } from "@playwright/test";
import { Pool } from "pg";
import { signUpAdmin, uniqueAdminEmail, uniqueEmail } from "./helpers";

test("a partner enquiry has an owner, a next step and a stage, and a late one is flagged", async ({ page, browser, request }) => {
  test.skip(process.env.E2E_DISPOSABLE_DB !== "1", "Disposable local database required");
  const db = new Pool({ connectionString: process.env.DATABASE_URL });
  const name = `Cooperative ${Date.now()}`;
  try {
    // The offer and its next action are on the first screen of a phone.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/partners");
    await expect(page.getByRole("link", { name: "Discuss a pilot" })).toBeInViewport();

    await db.query("insert into enquiries (name, email, topic, message, created_at) values ($1, $2, 'pilot', 'We grow tomatoes', now() - interval '3 days'), ($3, $2, 'support', 'Help', now())", [name, uniqueEmail("lead"), `${name} help`]);
    const health = await (await request.get("/api/cron/health", { headers: { authorization: "Bearer local-e2e-cron" } })).json();
    expect(health.snapshot.enquiries.late).toBeGreaterThan(0);
    expect(JSON.stringify(health)).not.toContain(name);

    const admin = await (await browser.newContext({ viewport: { width: 320, height: 640 } })).newPage();
    const owner = `Founder ${Date.now()}`;
    await signUpAdmin(admin, { email: uniqueAdminEmail(), name: owner });
    await admin.goto("/admin/enquiries?status=action");
    const lead = admin.locator("details").filter({ hasText: name }).first();
    await expect(lead).toContainText("Reply overdue");
    await expect(lead).toContainText("No owner");
    await expect(admin.getByText(`${name} help`)).toHaveCount(0);
    await lead.locator("summary").first().click();
    const plan = lead.getByRole("form", { name: "Follow-up plan" });
    await plan.getByLabel("Owner").selectOption({ label: owner });
    await plan.getByLabel("Do it by").fill("2026-12-30");
    const save = plan.getByRole("button", { name: "Save plan" });
    await save.click();
    await expect(plan.getByRole("alert")).toHaveText("Say what the next step is.");
    await plan.getByLabel("Next step").fill("Call about the number of growers");
    await plan.getByLabel("Stage").selectOption({ label: "Paid" });
    await save.click();
    await expect(plan.getByRole("alert")).toHaveText("Enter the amount received before marking this as paid.");
    await plan.getByLabel("Stage").selectOption({ label: "Qualified" });
    await plan.getByLabel("Cases agreed").fill("40");
    await save.click();
    await expect(plan.getByRole("status")).toHaveText("Plan saved.");
    await expect(lead).toContainText(`${owner} · Call about the number of growers, 2026-12-30 · Qualified`);
    expect(await admin.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

    // Saved by someone else meanwhile. Their change is not silently undone.
    await db.query("update enquiry_plans set next_step = 'Changed elsewhere', updated_at = now() + interval '1 second' where enquiry_id = (select id from enquiries where name = $1)", [name]);
    await plan.getByLabel("Next step").fill("Mine");
    await save.click();
    await expect(plan.getByRole("alert")).toHaveText(/Someone else changed this plan/);

    // Replied, but the next step is past its day, so it still needs action.
    await lead.getByLabel("Status").selectOption("active");
    await expect(lead).toContainText("Next step due");
    expect((await db.query("select replied_at is not null as replied from enquiries where name = $1", [name])).rows).toEqual([{ replied: true }]);
    await admin.goto("/admin/enquiries");
    await expect(admin.getByRole("region", { name: "Partners" })).toContainText("Qualified");

    // Other enquiries have an owner and next step, and no partner fields.
    const help = admin.locator("details").filter({ hasText: `${name} help` }).first();
    await help.locator("summary").first().click();
    await expect(help.getByLabel("Owner")).toBeVisible();
    await expect(help.getByLabel("Stage")).toHaveCount(0);
    await admin.context().close();
  } finally {
    await db.query("delete from enquiries where name like $1", [`${name}%`]);
    await db.end();
  }
});
