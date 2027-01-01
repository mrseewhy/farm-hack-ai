import { expect, test } from "@playwright/test";
import { Pool } from "pg";
import { chatCleanup, chatNumber, reference, sendSymptom, signUp, signUpAdmin, uniqueAdminEmail, uniqueEmail } from "./helpers";

test("WhatsApp taps and answers by people are counted apart, and a chat is linked only once confirmed", async ({ page, browser, request }) => {
  test.skip(process.env.E2E_DISPOSABLE_DB !== "1", "Disposable local database required");
  const db = new Pool({ connectionString: process.env.DATABASE_URL });
  const clean = await chatCleanup(db);
  const taps = async () => (await db.query("select coalesce(sum(count), 0)::int as n from link_taps")).rows[0].n;
  const before = await taps();
  try {
    await page.goto("/contact");
    const link = page.getByRole("link", { name: /Message the team on WhatsApp/ });
    await expect(link).toContainText("A person replies when they can. There are no AI answers there.");
    await expect(link).toHaveAttribute("href", "/whatsapp");
    const browserAgent = { "user-agent": "Mozilla/5.0 (Linux; Android 14)" };
    const tap = await request.get("/whatsapp", { headers: browserAgent, maxRedirects: 0 });
    expect([tap.status(), tap.headers().location]).toEqual([307, "https://wa.me/2348000000000"]);
    // Loading ahead and link previews are not taps.
    await request.get("/whatsapp", { headers: { ...browserAgent, "sec-purpose": "prefetch" }, maxRedirects: 0 });
    await request.get("/whatsapp", { headers: { "user-agent": "facebookexternalhit/1.1 preview" }, maxRedirects: 0 });
    expect(await taps()).toBe(before + 1);

    await signUp(page, { email: uniqueEmail("whatsapp") });
    await sendSymptom(page, "White powder on the leaves");
    const chat = await chatNumber(page);
    const code = await reference(chat);

    const admin = await (await browser.newContext({ viewport: { width: 320, height: 640 } })).newPage();
    await signUpAdmin(admin, { email: uniqueAdminEmail() });
    await admin.goto("/admin/results");
    const panel = admin.getByRole("region", { name: "WhatsApp, answered by people" });
    await panel.getByText("Record a WhatsApp question").click();
    const form = panel.getByRole("form");
    const record = form.getByRole("button", { name: "Record it" });
    await form.getByLabel("Language").selectOption("Pidgin");
    await form.getByLabel("Minutes it took you").fill("12");
    await form.getByLabel(/^Web chat number/).fill(code.toLowerCase());
    await form.getByLabel("They agreed to get help on WhatsApp").check();
    await record.click();
    await expect(panel.getByRole("alert")).toContainText("Ask the grower to describe the question");
    await form.getByLabel(/^They described the question/).check();
    await record.click();
    await expect(panel.getByRole("status")).toHaveText("Recorded.");
    expect(await admin.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    expect((await db.query("select language, result, minutes from staffed_answers where conversation_id = $1", [chat])).rows).toEqual([{ language: "Pidgin", result: "answered", minutes: 12 }]);

    // A made-up number is refused. An unanswered one is not a completed answer.
    const completed = async () => Number(await panel.locator("dd").first().textContent());
    await expect(panel).toContainText("1 conversation recorded");
    const done = await completed();
    await form.getByLabel("Minutes it took you").fill("3");
    await form.getByLabel(/^Web chat number/).fill("0000-0000");
    await form.getByLabel(/^They described the question/).check();
    await form.getByLabel("They agreed to get help on WhatsApp").check();
    await record.click();
    await expect(panel.getByRole("alert")).toContainText("No chat has that number");
    await form.getByLabel(/^Web chat number/).fill("");
    await form.getByLabel("How it ended").selectOption("silent");
    await record.click();
    await expect(panel.getByRole("status")).toHaveText("Recorded.");
    await expect(panel).toContainText("2 conversations recorded");
    expect(await completed()).toBe(done);
    await admin.context().close();
  } finally {
    await db.query("delete from staffed_answers");
    await clean();
    await db.end();
  }
});
