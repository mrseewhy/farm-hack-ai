import { expect, test, type Page } from "@playwright/test";
import { Pool } from "pg";
import { invite, readInvitation, sendSymptom, signUp, signUpAdmin, uniqueAdminEmail, uniqueEmail } from "./helpers";

test.skip(process.env.E2E_DISPOSABLE_DB !== "1", "Disposable local database required");
const db = new Pool({ connectionString: process.env.DATABASE_URL });
test.afterAll(async () => { await db.end(); });

const fits = async (page: Page, width: number) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
const acceptance = (page: Page) => page.getByRole("checkbox", { name: /I agree to the collection/ });
const consents = async (email: string) => (await db.query(
  `select consent_key k, source s, revoked_at is not null r from user_consents
   where user_id = (select id from "user" where email = $1) order by id`, [email])).rows;

test("an invited farmer joins in person with their own password and choices", async ({ page, browser }) => {
  const email = uniqueEmail("invited");
  await signUpAdmin(page, { email: uniqueAdminEmail(), name: "Team lead" });
  await page.goto("/admin/farmers");
  await page.setViewportSize({ width: 320, height: 720 });
  const first = await invite(page, "Amina Musa", email);
  await fits(page, 320);

  // A replaced link stops working.
  const row = page.locator("main li").filter({ hasText: email });
  await row.getByRole("button", { name: "New link" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "New link" }).click();
  const invitation = await readInvitation(page);
  // Assisted: a member of staff opens the link on their own phone.
  await page.goto(invitation.link);
  await expect(page.getByText("This device is signed in to another account.")).toBeVisible();
  await expect(page.getByLabel("Six-digit code")).toHaveCount(0);

  const context = await browser.newContext({ viewport: { width: 320, height: 720 } });
  const farmer = await context.newPage();
  await farmer.goto(first.link);
  await expect(farmer.locator("main").getByRole("alert")).toContainText("This invitation can’t be used");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByLabel("Six-digit code")).toBeVisible();

  // The page names nobody, and nothing optional is ticked for them.
  await farmer.goto(invitation.link);
  await expect(farmer.locator("body")).not.toContainText("Amina");
  await expect(farmer.locator("body")).not.toContainText(email);
  await expect(farmer.getByRole("checkbox")).toHaveCount(4);
  await expect(farmer.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await expect(acceptance(farmer)).toHaveAttribute("required");
  await fits(farmer, 320);
  await farmer.getByLabel("Six-digit code").fill(invitation.code === "111111" ? "222222" : "111111");
  await farmer.getByLabel("Choose a password").fill("Amina-own-password");
  await farmer.getByRole("checkbox", { name: /Join the field trial/ }).check();
  await acceptance(farmer).check();
  await farmer.getByRole("button", { name: "Join" }).click();
  await expect(farmer.locator("main").getByRole("alert")).toContainText("That code is not right");
  await farmer.getByLabel("Six-digit code").fill(invitation.code);
  await farmer.getByRole("button", { name: "Join" }).click();
  await expect(farmer).toHaveURL("/chat");
  expect(await consents(email)).toEqual([
    { k: "data_processing", s: "invitation", r: false }, { k: "pilot", s: "invitation", r: false }]);
  await sendSymptom(farmer, "My tomato leaves are yellow.", "Tomato");

  // The link is used up.
  await page.goto(invitation.link);
  await expect(page.locator("main").getByRole("alert")).toContainText("This invitation can’t be used");
  await context.close();
});

test("a cancelled invitation stops working and is removed", async ({ page, browser }) => {
  const email = uniqueEmail("cancelled");
  await signUpAdmin(page, { email: uniqueAdminEmail() });
  await page.goto("/admin/farmers");
  const { link } = await invite(page, "Bala", email);
  const row = page.locator("main li").filter({ hasText: email });
  await row.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel invitation" }).click();
  await expect(row).toHaveCount(0);
  expect((await db.query("select 1 from account_invitations where email = $1", [email])).rowCount).toBe(0);
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(link);
  await expect(visitor.locator("main").getByRole("alert")).toContainText("This invitation can’t be used");
  await visitor.context().close();
});

test("a farmer with no record accepts before asking, and keeps the draft", async ({ page }) => {
  const email = uniqueEmail("no-history");
  await signUp(page, { email });
  const box = page.getByPlaceholder(/describe what you see/i);
  await box.fill("My maize leaves have holes.");
  // An open tab whose record disappears is still refused by the server.
  await db.query(`delete from user_consents where user_id = (select id from "user" where email = $1)`, [email]);
  await page.getByRole("button", { name: "Send message" }).click();
  await page.getByRole("group", { name: "Which plant is it?" }).getByRole("button", { name: "Maize", exact: true }).click();
  await expect(page.getByText("Read and accept the Privacy Policy before you ask a question.")).toBeVisible();
  expect((await db.query(`select 1 from conversations where user_id = (select id from "user" where email = $1)`, [email])).rowCount).toBe(0);
  expect(await consents(email)).toEqual([]);
  await acceptance(page).check();
  await page.getByRole("button", { name: "Accept and continue" }).click();
  await expect(box).toHaveValue("My maize leaves have holes.");
  expect(await consents(email)).toEqual([{ k: "data_processing", s: "chat", r: false }]);
});

test("a farmer changes choices and withdraws, and can still read saved chats", async ({ page, browser }) => {
  const email = uniqueEmail("withdraw");
  await signUp(page, { email });
  await sendSymptom(page, "My tomato leaves are yellow.", "Tomato");
  const chat = page.url();
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/profile");
  const research = page.getByRole("checkbox", { name: /Let staff study my questions/ });
  await expect(research).not.toBeChecked();
  await research.click();
  await expect(page.getByText("Your choice was saved.")).toBeVisible();
  await expect(research).toBeChecked();
  await fits(page, 320);

  const staff = await (await browser.newContext()).newPage();
  await signUpAdmin(staff, { email: uniqueAdminEmail() });
  await staff.goto("/admin/farmers?q=" + encodeURIComponent(email));
  await expect(staff.locator("main li")).toContainText("Accepted the current privacy policy · Agreed to: Research use");

  await research.click();
  await expect(research).not.toBeChecked();
  await page.getByRole("button", { name: "Withdraw my acceptance" }).click();
  await expect(page.getByText("You withdrew your acceptance.")).toBeVisible();
  await staff.reload();
  await expect(staff.locator("main li")).toContainText("Has not accepted the current privacy policy · No optional choices");
  await staff.context().close();

  await page.goto(chat);
  await expect(page.getByText("Observed signs", { exact: true })).toBeVisible();
  await expect(page.getByText("Read and accept the Privacy Policy")).toBeVisible();
  await expect(page.locator("main textarea")).toHaveCount(0);
  await fits(page, 320);
  await acceptance(page).check();
  await page.getByRole("button", { name: "Accept and continue" }).click();
  await expect(page.locator("textarea")).toBeVisible();
  expect(await consents(email)).toEqual([
    { k: "data_processing", s: "signup", r: true }, { k: "research", s: "profile", r: true },
    { k: "data_processing", s: "chat", r: false }]);
});
