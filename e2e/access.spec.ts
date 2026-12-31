import { expect, test, type Page, type Request } from "@playwright/test";
import { Pool } from "pg";
import { enterCode, invite, join, readInvitation, sendSymptom, setUpSecondStep, signUp, signUpAdmin, uniqueAdminEmail, uniqueEmail } from "./helpers";

test.skip(process.env.E2E_DISPOSABLE_DB !== "1", "Disposable local database required");
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const chats: number[] = [];
test.afterAll(async () => {
  // Leave no open cases in the shared review queue.
  await db.query("delete from conversations where id = any($1)", [chats]);
  await db.end();
});

const password = "Reviewer-own-password";
const fits = async (page: Page, width: number) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
const fresh = async (browser: import("@playwright/test").Browser, width = 1280) =>
  (await browser.newContext({ viewport: { width, height: 800 } })).newPage();

/** An answer in a new chat, with a farmer's concern so that staff see it. */
async function ask(page: Page, text: string) {
  await sendSymptom(page, text, "Tomato");
  const chat = Number(new URL(page.url()).pathname.split("/").pop());
  chats.push(chat);
  const { rows: [{ id }] } = await db.query("select max(id) id from assessments where conversation_id = $1", [chat]);
  await db.query("insert into answer_reports (assessment_id, source, reason) values ($1, 'report', 'wrong')", [id]);
  return { chat, id: Number(id) };
}

async function login(page: Page, email: string, secret: string) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(secret);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

test("an outside reviewer sees one assigned case and nothing else, even with copied staff requests", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const farmer = await fresh(browser);
  await signUp(farmer, { email: uniqueEmail("private-farmer"), name: "Private Farmer" });
  const mine = await ask(farmer, "Assigned question about yellow tomato leaves.");
  // The same chat goes on, and there is another chat.
  await farmer.getByPlaceholder(/describe what you see|ask/i).first().fill("Later question about my goats.");
  await farmer.getByRole("button", { name: /send message/i }).click();
  await expect.poll(async () => (await db.query("select count(*)::int n from assessments where conversation_id = $1", [mine.chat])).rows[0].n).toBe(2);
  const { rows: [later] } = await db.query("select max(id) id from assessments where conversation_id = $1", [mine.chat]);
  await db.query("insert into answer_reports (assessment_id, source, reason) values ($1, 'report', 'wrong')", [later.id]);
  await farmer.goto("/chat");
  const other = await ask(farmer, "Other question about spots on tomato fruit.");
  await db.query("insert into contact_permissions (assessment_id, contact, method, agreed_at) values ($1, '+2348012345678', 'phone', now())", [mine.id]);

  const staffEmail = uniqueAdminEmail(), email = uniqueEmail("reviewer"), name = `Dr Ade ${Date.now()}`;
  await signUpAdmin(page, { email: staffEmail, name: "Team lead" });
  await page.goto("/admin/admins");
  const sent: Request[] = [];
  page.on("request", (request) => { if (request.headers()["next-action"]) sent.push(request); });
  const invitation = await invite(page, name, email, "reviewer");
  const inviting = sent.find((request) => request.postData()?.includes(email))!;

  const reviewer = await fresh(browser, 320);
  await join(reviewer, invitation, password);
  // The password alone opens nothing.
  await reviewer.goto(`/admin/review/${mine.chat}`);
  await expect(reviewer).toHaveURL("/two-step");
  await fits(reviewer, 320);
  await setUpSecondStep(reviewer, email, password);
  await expect(reviewer.getByText("Nothing assigned to you")).toBeVisible();
  await fits(reviewer, 320);
  await reviewer.goto(`/admin/review/${mine.chat}`);
  await expect(reviewer).toHaveURL("/admin/dashboard");

  // Choices made before the page is ready would silently revert, so every
  // staff form on it arrives switched off.
  const early = await (await page.request.get(`/admin/review/${mine.chat}?assessmentId=${mine.id}`)).text();
  const forms = early.match(/<form[^>]*><fieldset[^>]*>/g) ?? [];
  expect(forms).toHaveLength(3);
  for (const form of forms) expect(form).toMatch(/method="post".*disabled=""/);
  await page.goto(`/admin/review/${mine.chat}?assessmentId=${mine.id}`);
  await page.getByLabel("Reviewer").selectOption({ label: `${name} (outside reviewer)` });
  await page.getByRole("button", { name: "Save assignment" }).click();
  await expect(page.getByText("Assignment saved.")).toBeVisible();
  const assigning = sent.at(-1)!;

  await reviewer.goto("/admin/dashboard");
  const cases = reviewer.getByRole("region", { name: "Review queue" }).getByRole("link", { name: /Conversation #/ });
  await expect(cases).toHaveCount(1);
  await reviewer.getByRole("button", { name: "Open admin navigation" }).click();
  await expect(reviewer.getByRole("navigation", { name: "Admin navigation" }).getByRole("link")).toHaveText(["Dashboard"]);
  await reviewer.keyboard.press("Escape");
  await cases.click();
  await expect(reviewer.getByText("Assigned question about yellow").first()).toBeVisible();
  await expect(reviewer.getByText("Human safety review")).toBeVisible();
  await fits(reviewer, 320);
  // Asking for the later answer by its address still gives only the assigned one.
  await reviewer.goto(`/admin/review/${mine.chat}?assessmentId=${later.id}`);
  await expect(reviewer.getByText("Assigned question about yellow").first()).toBeVisible();
  const html = await reviewer.content();
  for (const secret of ["goats", "+2348012345678", "Private Farmer", "private-farmer", "Team lead", "Save assignment", "Agreed to contact"]) {
    expect(html, secret).not.toContain(secret);
  }
  for (const path of [`/admin/review/${other.chat}`, "/admin/enquiries", "/admin/farmers", "/admin/admins", "/admin/guidance", "/admin/activity", "/chat"]) {
    await reviewer.goto(path);
    await expect(reviewer, path).toHaveURL("/admin/dashboard");
  }

  // Send the reviewer's session with requests copied from a staff browser.
  const replay = (from: Page, request: Request, to: string, change = (body: string) => body) => {
    const { "next-action": action, "content-type": type } = request.headers();
    return from.request.post(to, { headers: { "next-action": action, "content-type": type, origin: new URL(page.url()).origin },
      data: Buffer.from(change(request.postData()!)), maxRedirects: 0 });
  };
  const target = `/admin/review/${mine.chat}?assessmentId=${mine.id}`;
  const guest = uniqueEmail("forged");
  const forge = (body: string) => body.replace(email, guest);
  const take = (body: string) => body.replace(String(mine.id), String(other.id));
  const invited = async () => (await db.query("select 1 from account_invitations where email = $1", [guest])).rowCount;
  const assigned = async () => (await db.query("select 1 from review_assignments where assessment_id = $1", [other.id])).rowCount;
  await replay(reviewer, inviting, target, forge);
  await replay(reviewer, assigning, target, take);
  expect([await invited(), await assigned()]).toEqual([0, 0]);
  // The same copies do work for staff, so the refusals above were real.
  await replay(page, inviting, target, forge);
  await replay(page, assigning, target, take);
  expect([await invited(), await assigned()]).toEqual([1, 1]);
  await db.query("delete from review_assignments where assessment_id = $1", [other.id]);

  await reviewer.goto(target);
  await reviewer.getByLabel("Private notes").fill("Matches the guidance.");
  await db.query("delete from contact_permissions where assessment_id = $1", [mine.id]);
  await reviewer.getByRole("button", { name: "Save review" }).click();
  // The case is closed, so it is no longer theirs to read.
  await expect(reviewer).toHaveURL("/admin/dashboard");
  await expect(reviewer.getByText("Nothing assigned to you")).toBeVisible();
  await page.goto(target);
  await expect(page.locator("main")).toContainText(name);
  const { rows } = await db.query(`select action, metadata::jsonb ->> 'role' as role, metadata::jsonb ->> 'scope' as scope
    from admin_audit_events where admin_id = (select id from "user" where email = $1) order by id desc limit 2`, [email]);
  expect(rows.find(({ action }) => action === "record_safety_review")).toEqual({ action: "record_safety_review", role: "reviewer", scope: "assigned case" });
  await Promise.all([reviewer.context().close(), farmer.context().close()]);
});

test("an expert approves guidance from their own account before a colleague publishes it", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const email = uniqueEmail("expert"), name = `Dr Bisi ${Date.now()}`, problem = `Expert test ${Date.now()}`;
  await signUpAdmin(page, { email: uniqueAdminEmail(), name: "Author" });
  await page.goto("/admin/admins");
  const expertPage = await fresh(browser, 320), colleague = await fresh(browser);
  await join(expertPage, await invite(page, name, email, "reviewer"), password);
  await setUpSecondStep(expertPage, email, password);
  await signUpAdmin(colleague, { email: uniqueAdminEmail(), name: "Colleague" });

  await page.goto("/admin/guidance");
  const dialog = page.getByRole("dialog");
  await page.getByRole("button", { name: "Create guidance article" }).click();
  for (const [label, value] of Object.entries({ Problem: problem, Signs: "Pale spots", "Distinguishing questions": "When?", "Approved actions": "Inspect leaves" })) {
    await dialog.getByLabel(label, { exact: true }).fill(value);
  }
  await dialog.getByLabel("Provenance").selectOption("expert_reviewed");
  await expect(dialog.getByLabel("Reviewer name")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Create article" }).click();
  const cardOn = (tab: Page) => tab.locator('[data-slot="card"]').filter({ hasText: problem });
  const card = cardOn(page);
  await card.getByRole("button", { name: "Send to review" }).click();
  await card.getByLabel("Expert", { exact: true }).selectOption({ label: `${name} (outside reviewer)` });
  await card.getByRole("button", { name: "Ask to check" }).click();
  await expect(card).toContainText(`Waiting for ${name}.`);

  await colleague.goto("/admin/guidance");
  await cardOn(colleague).getByRole("button", { name: "Publish" }).click();
  await expect(colleague.getByRole("dialog").getByRole("button", { name: "Publish", exact: true })).toBeDisabled();

  await expertPage.reload();
  const work = expertPage.getByRole("region", { name: "Guidance to check" });
  await expect(work).toContainText("Pale spots");
  await fits(expertPage, 320);
  await work.getByLabel("Your decision").selectOption("approved");
  await work.getByLabel("What you checked").fill("Matches field practice.");
  await work.getByRole("button", { name: "Save decision" }).click();
  await expect(work).toContainText("You approved this");

  await colleague.reload();
  await expect(cardOn(colleague)).toContainText(`${name} approved this revision`);
  await cardOn(colleague).getByRole("button", { name: "Publish" }).click();
  await colleague.getByRole("dialog").getByRole("button", { name: "Publish", exact: true }).click();
  // "Reviewed by" shows from approval on, so wait for publishing itself.
  await expect(colleague.getByRole("dialog")).toBeHidden();
  await expect(cardOn(colleague)).toContainText(`Reviewed by ${name}`);
  await expertPage.reload();
  await expect(work).toContainText("Nothing is waiting for you.");
  await Promise.all([expertPage.context().close(), colleague.context().close()]);
});

test("a team member signs in with a code or a recovery code, and an administrator resets a lost phone", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const email = uniqueEmail("lost-phone");
  await signUpAdmin(page, { email: uniqueAdminEmail(), name: "Team lead" });
  await page.goto("/admin/admins");
  const member = await fresh(browser, 320);
  await join(member, await invite(page, "Efe", email, "manager"), password);
  const codes = await setUpSecondStep(member, email, password);
  expect(codes).toHaveLength(10);

  await member.context().clearCookies();
  await login(member, email, password);
  await member.getByLabel("Six-digit code").fill("12345");
  await member.getByRole("button", { name: "Continue" }).click();
  await expect(member.getByRole("alert").filter({ hasText: "That code didn’t work" })).toBeVisible();
  await member.goto("/admin/dashboard");
  await expect(member).toHaveURL("/login");
  await login(member, email, password);
  await enterCode(member, email);
  await expect(member).toHaveURL("/admin/dashboard");

  await member.context().clearCookies();
  await login(member, email, password);
  await fits(member, 320);
  await member.getByRole("button", { name: "Use a recovery code" }).click();
  await member.getByLabel("Recovery code").fill(codes[0]);
  await member.getByRole("button", { name: "Continue" }).click();
  await expect(member).toHaveURL("/admin/dashboard");
  // New recovery codes replace the old ones.
  await member.goto("/two-step");
  await member.getByLabel("Your password").fill(password);
  await member.getByRole("button", { name: "Get new recovery codes" }).click();
  await expect(member.getByRole("list", { name: "Recovery codes" })).not.toContainText(codes[1]);

  const row = page.locator("main li").filter({ hasText: email });
  await page.reload();
  await expect(row).toContainText("Two-step sign-in on");
  await row.getByRole("button", { name: "Reset sign-in" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Reset sign-in" }).click();
  const reset = await readInvitation(page);
  await expect(page.getByRole("region", { name: "Invitations" })).toContainText("Waiting to reset their sign-in");
  await member.goto("/admin/dashboard");
  await expect(member).toHaveURL("/login");
  await member.goto(reset.link);
  await expect(member.getByRole("heading", { name: "Reset your sign-in" })).toBeVisible();
  await member.getByLabel("Six-digit code").fill(reset.code);
  await member.getByLabel("Choose a password").fill("Brand-new-password");
  await fits(member, 320);
  await member.getByRole("button", { name: "Reset sign-in" }).click();
  await setUpSecondStep(member, email, "Brand-new-password");
  await expect(member.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await member.context().close();
});
