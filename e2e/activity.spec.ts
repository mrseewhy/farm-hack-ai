import { expect, test } from "@playwright/test";
import { Pool } from "pg";
import { setUpSecondStep, signUp, signUpAdmin, uniqueEmail, uniqueAdminEmail, sendSymptom } from "./helpers";

const local = ["localhost", "127.0.0.1", "[::1]"].includes(new URL(process.env.DATABASE_URL ?? "http://invalid").hostname);
const db = new Pool({ connectionString: process.env.DATABASE_URL });
test.afterAll(async () => { await db.end(); });

test("activity is personal by default and platform history is restricted to admins", async ({page, browser}) => {
  await page.goto("/profile/activity");
  await expect(page).toHaveURL("/login");
  const email = uniqueEmail("activity-owner");
  const adminEmail = uniqueAdminEmail();
  const name = "Mara " + Date.now();
  await signUp(page, { email, name });
  const description = "A private message about lower leaves turning yellow on my tomatoes.";
  await sendSymptom(page, description, "Tomato");
  await page.goto("/profile");
  await page.getByRole("link", {name:"My activity"}).click();
  await expect(page.getByText("Asked a crop question")).toBeVisible();
  await expect(page.getByText("Created account")).toBeVisible();
  await expect(page.locator("main")).not.toContainText(description);
  await page.goto("/admin/activity");
  await expect(page).toHaveURL("/chat");

  const admin = await browser.newPage({viewport:{width:1280,height:900}});
  await signUpAdmin(admin, {email:adminEmail,name:"Review Team"});
  await admin.getByRole("link",{name:"Activity",exact:true}).click();
  await expect(admin.getByRole("link",{name:"Platform activity"})).toHaveAttribute("aria-current","page");
  await admin.getByLabel("Search by name or email").fill(email);
  await admin.getByRole("button",{name:"Filter",exact:true}).click();
  await expect(admin.locator("main")).toContainText(name);
  await expect(admin.locator("main")).not.toContainText(adminEmail);
  await expect(admin.locator("main")).not.toContainText(description);
  await admin.getByRole("link",{name:new RegExp(name)}).first().click();
  await expect(admin.getByLabel("Remove user filter")).toBeVisible();
  const id = new URL(admin.url()).searchParams.get("user");
  expect(id).toBeTruthy();
  await admin.getByLabel("All activities").selectOption("chat");
  await admin.getByRole("button",{name:"Filter",exact:true}).click();
  await expect(admin.getByText("Asked a crop question")).toBeVisible();
  await expect(admin.getByText("Created account")).toHaveCount(0);
  for(const w of [320,390,768,1280]) {
    await admin.setViewportSize({width:w,height:850});
    expect(await admin.evaluate(()=> document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
  }
  await admin.goto("/admin/activity?view=mine&user="+id);
  await expect(admin.locator("main")).not.toContainText(name);
  await expect(admin.getByText("Asked a crop question")).toHaveCount(0);
  await expect(admin.getByText("Turned on two-step sign-in")).toBeVisible();
  await admin.goto("/profile");
  await admin.getByRole("link",{name:"My activity"}).click();
  await expect(admin).toHaveURL("/admin/activity?view=mine");
  await admin.close();
});

test("a manager cannot request another account's history or staff management", async ({page})=>{
  test.skip(!local || process.env.E2E_DISPOSABLE_DB !== "1" || !!process.env.E2E_BASE_URL, "Disposable local database required");
  const email = uniqueEmail("manager");
  await signUp(page,{email});
  const manager = (await db.query('update "user" set role=$1 where email=$2 returning id',["manager",email])).rows[0];
  // A new role opens nothing until the second step is set up.
  await page.goto("/admin/activity");
  await setUpSecondStep(page, email, "Vunata-e2e-2026");
  await page.goto("/admin/activity?user=someone-else&view=platform&q=other");
  await expect(page.getByText("Account role changed")).toBeVisible();
  await expect(page.getByText("Created account")).toBeVisible();
  await expect(page.getByText("Platform activity")).toHaveCount(0);
  await page.goto("/admin/activity?view=mine");
  await expect(page).toHaveURL("/admin/activity?view=mine");
  await expect(page.getByRole("link",{name:"Platform activity"})).toHaveCount(0);
  await page.goto("/admin/admins");
  await expect(page).toHaveURL("/admin/dashboard");
  await expect(page.getByRole("link",{name:"Admins",exact:true})).toHaveCount(0);
  await page.goto("/admin/enquiries");
  await expect(page).toHaveURL("/admin/enquiries");
  await db.query("insert into activity_events(user_id,role,action) select $1,'manager','export' from generate_series(1,16)",[manager.id]);
  await page.goto("/profile/activity");
  await expect(page.getByText("Exported account data")).toHaveCount(15);
  await page.getByRole("link",{name:"Older"}).click();
  await expect(page.getByText("Created account")).toBeVisible();
  await expect(page.getByText("Exported account data")).toHaveCount(1);
});
