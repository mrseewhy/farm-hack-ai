import { access } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { Pool } from "pg";
import { invite, join, sendSymptom, setUpSecondStep, signUp, signUpAdmin, taggedPhoto, uniqueAdminEmail, uniqueEmail, chatNumber, publicId } from "./helpers";

test.skip(process.env.E2E_DISPOSABLE_DB !== "1", "Disposable local database required");
const db = new Pool({ connectionString: process.env.DATABASE_URL });
test.afterAll(() => db.end());

test("a photo opens only for its farmer, staff and the assigned reviewer, and stops when access ends", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const fresh = async () => (await browser.newContext()).newPage();
  const email = uniqueEmail("photo-owner"), expert = uniqueEmail("photo-expert"), password = "Reviewer-own-password";
  await signUp(page, { email });
  await page.locator("input[type=file]").setInputFiles(await taggedPhoto());
  await sendSymptom(page, "Spots on my tomato leaves", "Tomato");
  const chat = await chatNumber(page);
  const { rows: [photo] } = await db.query(`select i.public_id as id, i.cloudinary_public_id as file, a.id as answer from message_images i
    join messages m on m.id = i.message_id join assessments a on a.message_id = m.id where m.conversation_id = $1`, [chat]);
  const address = `/api/photos/${photo.id}`;
  const status = async (tab: Page) => (await tab.request.get(address)).status();
  const image = page.getByRole("img", { name: "Crop photo", exact: true });

  // The farmer sees it, straight after sending and after a reload.
  await expect.poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(600);
  await page.reload();
  await expect.poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(600);
  const opened = await page.request.get(address);
  expect(opened.headers()["cache-control"]).toBe("private, no-cache");
  // A repeat view is checked again but sends no picture data.
  const repeat = { headers: { "if-none-match": opened.headers().etag } };
  expect((await page.request.get(address, repeat)).status()).toBe(304);
  const html = await page.content();
  for (const secret of [photo.file, "cloudinary", "e2e-uploads"]) expect(html).not.toContain(secret);
  await page.goto("/profile");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /download/i }).first().click();
  const exported = await (await import("node:fs/promises")).readFile((await (await download).path())!, "utf8");
  expect(exported).toContain(address);
  expect(exported).not.toContain(photo.file);

  const [anyone, neighbour, staff, reviewer] = [await fresh(), await fresh(), await fresh(), await fresh()];
  await signUp(neighbour, { email: uniqueEmail("photo-neighbour") });
  for (const tab of [anyone, neighbour]) {
    expect(await status(tab)).toBe(404);
    // Knowing the browser's cache mark does not help either.
    expect((await tab.request.get(address, repeat)).status()).toBe(404);
  }
  // The shared image resizer must not fetch or keep a copy.
  for (const tab of [page, anyone]) {
    expect((await tab.request.get(`/_next/image?url=${encodeURIComponent(address)}&w=640&q=75`)).status()).toBe(400);
  }
  // Not by number, and not by another made-up id.
  for (const id of ["0", "1", "-1", "1e3", "999999999", "abc", "00000000-0000-4000-8000-000000000000", `${photo.id}x`]) expect((await page.request.get(`/api/photos/${id}`)).status()).toBe(404);

  await signUpAdmin(staff, { email: uniqueAdminEmail() });
  expect(await status(staff)).toBe(200);
  await staff.goto("/admin/admins");
  await join(reviewer, await invite(staff, "Dr Photo", expert, "reviewer"), password);
  const { rows: [{ id: expertId }] } = await db.query('select id from "user" where email = $1', [expert]);
  await db.query("insert into answer_reports (assessment_id, source, reason) values ($1, 'report', 'wrong')", [photo.answer]);
  const assign = (id: string | null) => db.query(`insert into review_assignments (assessment_id, assignee_id, assigned_by) values ($1, $2, 'test')
    on conflict (assessment_id) do update set assignee_id = excluded.assignee_id`, [photo.answer, id]);
  await assign(expertId);
  // Assigned, but without the second step.
  expect(await status(reviewer)).toBe(404);
  await setUpSecondStep(reviewer, expert, password);
  expect(await status(reviewer)).toBe(200);
  await reviewer.goto(`/admin/review/${await publicId("conversations", chat)}`);
  const shown = reviewer.getByRole("img", { name: /crop photo/i });
  // Photos further down the page load when scrolled to.
  await shown.scrollIntoViewIfNeeded();
  await expect.poll(() => shown.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(600);
  await assign(null);
  expect(await status(reviewer)).toBe(404);

  // An expired sign-in stops at once.
  await db.query(`update session set "expiresAt" = now() - interval '1 minute' where "userId" = $1`, [expertId]);
  await assign(expertId);
  expect(await status(reviewer)).toBe(404);

  await page.goto(`/chat/${await publicId("conversations", chat)}`);
  page.on("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: /delete conversation/i }).click();
  await expect(page).toHaveURL(/\/chat$/);
  for (const tab of [page, staff]) expect(await status(tab)).toBe(404);
  expect((await page.request.get(address, repeat)).status()).toBe(404);
  await expect(access(photo.file.replace("e2e/", ".e2e-uploads/"))).rejects.toThrow();
  await Promise.all([anyone, neighbour, staff, reviewer].map((tab) => tab.context().close()));
});
