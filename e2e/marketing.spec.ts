import { signUp, signUpAdmin, uniqueAdminEmail, uniqueEmail } from "./helpers";
import { test, expect, type Page, type Locator } from "@playwright/test";

const pages = [
  ["/", "Home"],
  ["/about", "About"],
  ["/partners", "Partners"],
  ["/how-it-works", "How it works"],
  ["/faqs", "FAQs"],
  ["/contact", "Contact"],
];

const saved = "Open saved chats";
/** Ordinary sign-in only. `from=chat` would move this browser's guest chat. */
async function expectSavedLinks(scope: Page | Locator, count: number) {
  // The phone menu and the wide header each hold one, and only one shows.
  const links = scope.locator('a[href^="/login"]').filter({ hasText: saved });
  await expect(links).toHaveCount(count && count + 1);
  for (const link of await links.all()) await expect(link).toHaveAttribute("href", "/login");
  await expect(scope.locator('header a[href*="from=chat"], footer a[href*="from=chat"], header a[href^="/signup"], footer a[href^="/signup"]')).toHaveCount(0);
}

for (const width of [320, 1280]) {
  test(`public pages and chat navigation at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    await expect(page.locator("#partners, #about, #faq, #how-it-works")).toHaveCount(0);
    for (const [path, label] of pages) {
      if (width === 320) await page.getByRole("button", { name: "Open menu" }).click();
      const nav = page.getByRole("navigation", { name: width === 320 ? "Mobile" : "Main" });
      await expect(nav.getByRole("link")).toHaveText([...pages.map(([, name]) => name), ...(width === 320 ? [saved] : [])]);
      await nav.getByRole("link", { name: label, exact: true }).click();
      await expect(page).toHaveURL(path);
      await expect(page.locator("main h1")).toBeVisible();
      await expect(page.locator("body")).not.toContainText(/IP address|Nigerian (farmers|growers|cooperatives)|farmers in Nigeria/i);
      if (path !== "/") {
        await expect(page.locator("main header h1")).toContainText(label);
        await expect(page.locator("main header p")).toBeVisible();
      }
      // One way back in from the menu and one from the footer. Nothing asks for an account.
      await expectSavedLinks(page, 2);
      const actions = page.getByRole("link", { name: "Ask Vunata" });
      await expect(actions.first()).toBeVisible();
      for (const action of await actions.all()) await expect(action).toHaveAttribute("href", "/chat");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
    await page.getByRole("link", { name: "Ask Vunata" }).first().click();
    await expect(page).toHaveURL(/\/chat$/);
    await expect(page.locator("main h1")).toBeVisible();
  });
}

test("partner enquiry, FAQ links and privacy header", async ({ page }) => {
  await page.goto("/partners");
  await page.getByRole("link", { name: "Discuss a pilot" }).click();
  await expect(page).toHaveURL("/contact?topic=pilot");
  await expect(page.getByRole("heading", { name: "Discuss a pilot" })).toBeVisible();
  await page.goto("/faqs");
  await page.getByText("Can I use Vunata offline?").click();
  await page.getByRole("link", { name: /add Vunata/ }).click();
  await expect(page).toHaveURL("/how-it-works#install");
  await expect(page.locator("#install")).toBeInViewport();
  await page.getByRole("link", { name: "Privacy Policy" }).click();
  await expect(page.locator("main header h1")).toHaveText("Privacy Policy");
  await expect(page.locator("main header p")).toBeVisible();
  await expectSavedLinks(page, 2);
});

test("Home offers crop examples and short introductions to the other pages", async ({ page }) => {
  await page.goto("/");
  const main = page.getByRole("main");
  for (const [path] of pages.slice(1)) {
    await expect(main.locator(`a[href="${path}"]`).first()).toBeVisible();
  }
  await main.getByRole("button", { name: "Cassava" }).click();
  await expect(main.getByText(/My cassava leaves/)).toBeVisible();
  await main.getByLabel("Sample language").selectOption("Hausa");
  await expect(main.getByText(/Ganyen rogona/)).toBeVisible();
  await expect(main.locator("details")).toHaveCount(3);
  await main.getByText("Do I need an account?").click();
  await expect(main.getByRole("link", { name: "ask one crop question" })).toHaveAttribute("href", "/chat");
  await main.getByRole("link", { name: "View all FAQs" }).click();
  await expect(page).toHaveURL("/faqs");
  await expect(page.getByText("Can I use my own language?")).toBeVisible();
});

test("FAQ search includes answers, filters topics and clears empty results", async ({ page }) => {
  await page.goto("/faqs");
  const search = page.getByLabel("Search the FAQs");
  await search.fill("Cloudinary");
  await expect(page.locator("details")).toHaveCount(1);
  await page.getByText("What happens to my messages and photos?").click();
  await expect(page.getByText(/Cloudinary stores crop photos/)).toBeVisible();
  await page.getByRole("button", { name: "Getting started" }).click();
  await expect(page.getByRole("heading", { name: "Try a different search" })).toBeVisible();
  await page.getByRole("button", { name: "Show all questions" }).click();
  await expect(search).toHaveValue("");
  await page.getByRole("button", { name: "Partnerships", exact: true }).click();
  await expect(page.locator("details")).toHaveCount(2);
});

test("partner and data links select the right message topic", async ({ page }) => {
  await page.goto("/partners");
  await page.getByRole("link", { name: "Offer your expertise" }).click();
  const topic = page.getByLabel("What can we help with?");
  await expect(topic).toHaveValue("expertise");
  await topic.selectOption("support");
  await expect(page.getByRole("heading", { name: "Get help with the service" })).toBeVisible();
  await page.getByRole("link", { name: "Read our privacy notice" }).click();
  await page.getByRole("link", { name: "Ask about your data" }).click();
  await expect(topic).toHaveValue("privacy");
});

for (const width of [320, 1280]) {
  test(`chat and account pages share navigation and a compact footer at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 720 });
    const copyrightStyle = () => page.getByRole("contentinfo").getByText(/©/).evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        background: getComputedStyle(el.closest("footer")!).backgroundColor,
        color: style.color,
        font: style.font,
        border: getComputedStyle(el.parentElement!).borderTop,
        offset: el.getBoundingClientRect().left + el.getBoundingClientRect().width / 2 - document.documentElement.clientWidth / 2,
        paddingBelow: el.closest("footer")!.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom,
      };
    });
    await page.goto("/");
    const homeStyle = await copyrightStyle();
    expect(Math.abs(homeStyle.offset)).toBeLessThan(1);
    expect(homeStyle.border).toMatch(/^1px solid/);
    const legal = page.getByRole("contentinfo");
    await legal.getByRole("link", { name: "Terms of Use" }).click();
    await expect(page).toHaveURL("/terms");
    await expect(page.locator("main header h1")).toHaveText("Terms of Use");
    await expect(page.locator("main header p")).toBeVisible();
    await expect(page.getByText(/local agricultural adviser/i)).toBeVisible();
    expect(await copyrightStyle()).toEqual(homeStyle);
    await legal.getByRole("link", { name: "Privacy Policy" }).click();
    await expect(page).toHaveURL("/privacy");
    await expect(page.locator("main header h1")).toHaveText("Privacy Policy");
    await expect(page.getByText(/one question every 24 hours/i)).toBeVisible();
    expect(await copyrightStyle()).toEqual(homeStyle);
    for (const path of ["/chat", "/login", "/signup", "/forgot-password", "/reset-password"]) {
      await page.goto(path);
      const banner = page.getByRole("banner");
      await expect(banner).toHaveCount(1);
      await expectSavedLinks(banner, path === "/login" ? 0 : 1);
      await expect(page.locator("main#main")).toBeVisible();
      const footer = page.getByRole("contentinfo");
      await expect(footer).toHaveText(`© ${new Date().getFullYear()} Vunata`);
      expect(await copyrightStyle()).toEqual(homeStyle);
      if (path === "/chat") {
        await expect(footer).toBeInViewport();
        await expect(page.locator('main a[href="/privacy"]')).toHaveCount(0);
        await expect(page.locator("main")).not.toContainText(/preliminary AI guidance|IP address/i);
        await expect(banner.getByRole("link", { name: "Ask Vunata" })).toHaveCount(0);
      } else {
        await expect(banner.getByRole("link", { name: "Ask Vunata" })).toHaveAttribute("href", "/chat");
      }
      if (width === 320) await banner.getByRole("button", { name: "Open menu" }).click();
      const nav = banner.getByRole("navigation", { name: width === 320 ? "Mobile" : "Main" });
      await expect(nav.getByRole("link")).toHaveText([...pages.map(([, name]) => name), ...(width === 320 && path !== "/login" ? [saved] : [])]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await nav.getByRole("link", { name: "Home" }).click();
      await expect(page).toHaveURL("/");
    }
  });
}

test("footers reach the bottom of short and long pages after a resize", async ({ page }) => {
  for (const path of [...pages.map(([url]) => url), "/terms", "/privacy", "/chat", "/login", "/signup", "/forgot-password", "/reset-password"]) {
    await page.goto(path);
    const footer = page.getByRole("contentinfo");
    await expect(footer).toBeVisible();
    for (const [width, height] of [[390, 844], [1440, 1200], [320, 520]]) {
      await page.setViewportSize({ width, height });
      const layout = await footer.evaluate((el) => ({
        bottom: el.getBoundingClientRect().bottom + window.scrollY,
        pageHeight: document.documentElement.scrollHeight,
        contentEnd: document.querySelector("main")!.getBoundingClientRect().bottom,
        footerStart: el.getBoundingClientRect().top,
      }));
      expect(layout.bottom, path).toBeGreaterThanOrEqual(height - 1);
      expect(Math.abs(layout.pageHeight - layout.bottom), path).toBeLessThan(1);
      expect(layout.contentEnd, path).toBeLessThanOrEqual(layout.footerStart + 1);
      if (path === "/chat") expect(layout.pageHeight).toBe(height);
    }
  }
});

test("account forms stay usable when switching languages and pages", async ({ page }) => {
  await page.goto("/login");
  await expect(page.locator("main h1")).toHaveText("Welcome back");
  await page.getByRole("link", { name: "Create an account" }).click();
  await expect(page).toHaveURL("/signup");
  await page.locator("#name").fill("Test Farmer");
  for (const width of [320, 390, 1024, 1440]) {
    await page.setViewportSize({ width, height: 768 });
    for (const language of ["Yoruba", "Hausa", "Igbo", "English"]) {
      await page.locator("#language").selectOption(language);
      await expect(page.locator("#name")).toHaveValue("Test Farmer");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      expect(await page.locator("#account").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
  }
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(page.locator("#password")).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide password" }).click();
  await expect(page.locator("#password")).toHaveAttribute("type", "password");
  await expect(page.getByRole("checkbox")).toHaveAttribute("required", "");
  await page.getByRole("link", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/login");
  await expect(page.getByRole("link", { name: "Forgot password?" })).toHaveAttribute("href", "/forgot-password");
});

test("a sample leads to the worked example without sending a guest question", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "See a sample" }).click();
  await expect(page.locator("#examples")).toBeInViewport();
  await page.getByRole("button", { name: "Pepper" }).click();
  await expect(page.getByText(/My pepper plants wilt/)).toBeVisible();
  await page.getByRole("link", { name: /Sample question/ }).click();
  await expect(page).toHaveURL("/how-it-works");
  await expect(page.getByText(/Sample question from a tomato grower/)).toBeVisible();
  await page.getByRole("banner").getByRole("link", { name: "Ask Vunata" }).click();
  await page.getByRole("button", { name: "Privacy Policy" }).click();
  await expect(page.getByText(/We do not store the address/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("textarea")).toBeEnabled();
});

test("enquiries reach admins once, keep topic details separate and stay private", async ({ page, browser }) => {
  const email = uniqueEmail("contact");
  const name = "Amina " + Date.now();
  const message = "We want to discuss a maize pilot.";
  await page.setExtraHTTPHeaders({ "x-forwarded-for": "2001:db8:7::" + Date.now().toString(16).slice(-4) });
  await page.goto("/contact?topic=pilot");
  const topic = page.getByLabel("What can we help with?");
  const send = page.getByRole("button", { name: "Send message" });
  const received = page.getByRole("heading", { name: "Message received" });
  for (let i = 0; i < 2; i++) {
    await page.getByLabel("Organisation or group").fill("Test growers");
    await page.getByLabel("Region and country").fill("Ashanti, Ghana");
    await page.getByLabel("Your name").fill(name);
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Your message").fill("  ");
    await send.click();
    await expect(page.getByRole("alert").filter({ hasText: "Check your name" })).toBeVisible();
    await page.getByLabel("Your message").fill(message);
    if (!i) {
      await topic.selectOption("support");
      await expect(page.getByLabel("Organisation or group")).toHaveCount(0);
      await expect(page.getByLabel("Your message")).toHaveValue("");
      await topic.selectOption("pilot");
      await expect(page.getByLabel("Your message")).toHaveValue(message);
    }
    await send.click();
    await expect(received).toBeVisible();
    await page.getByRole("button", { name: "Send another message" }).click();
  }
  await page.getByLabel("Organisation or group").fill("Private group details");
  await topic.selectOption("support");
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Your message").fill("Help uploading a photo.");
  await send.click();
  await expect(received).toBeVisible();
  await page.goto("/admin/enquiries");
  await expect(page).toHaveURL("/login");
  await signUp(page, { email: uniqueEmail("user") });
  await page.goto("/admin/enquiries");
  await expect(page).toHaveURL("/chat");
  await expect(page.getByText(name)).toHaveCount(0);

  const admin = await browser.newPage();
  await signUpAdmin(admin, { email: uniqueAdminEmail() });
  await admin.getByRole("link", { name: /Open inbox/ }).click();
  const items = admin.locator("details").filter({ hasText: name });
  await expect(items).toHaveCount(2);
  const support = items.filter({ hasText: "Technical support" });
  await expect(support).not.toContainText("Private group details");
  const pilot = items.filter({ hasText: "Partnerships" });
  await pilot.locator("summary").first().click();
  await expect(pilot).toContainText("Ashanti, Ghana");
  await expect(pilot.getByRole("link", { name: email })).toHaveAttribute("href", /^mailto:/);
  await pilot.getByLabel("Status").selectOption("active");
  await expect(pilot.getByLabel("Status")).toHaveValue("active");
  await admin.reload();
  await admin.getByRole("link", { name: /^In progress/ }).click();
  await expect(items).toHaveCount(1);
  await pilot.locator("summary").first().click();
  await pilot.getByLabel("Status").selectOption("resolved");
  await expect(items).toHaveCount(0);
  await admin.getByRole("link", { name: /^Resolved/ }).click();
  await expect(items).toHaveCount(1);
  // The sender asks for it to be deleted. The other enquiry stays.
  await pilot.locator("summary").first().click();
  await pilot.getByText("Share or delete this enquiry").click();
  await expect(pilot).toContainText("wait for a reply from it before");
  admin.once("dialog", (dialog) => dialog.accept());
  await pilot.getByRole("button", { name: "Delete for good" }).click();
  await expect(items).toHaveCount(0);
  await admin.getByRole("link", { name: /^All/ }).click();
  await expect(items).toHaveCount(1);
  await expect(items).toContainText("Technical support");
  await admin.goto("/admin/activity?view=mine");
  await expect(admin.getByText("Deleted an enquiry").first()).toBeVisible();
  await admin.close();
});

test("home hero stays within 75–85vh and leaves room around each section", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  const hero = page.locator('section[aria-labelledby="hero-title"]');
  await expect(hero).not.toContainText(/guest|sign in/i);
  for (const [width, height] of [[320, 520], [375, 667], [390, 844], [667, 375], [768, 1024], [1280, 720], [1440, 900], [1920, 1080]]) {
    await page.setViewportSize({ width, height });
    const ratio = await hero.evaluate(el => el.getBoundingClientRect().height / innerHeight);
    expect(ratio, `${width}×${height}`).toBeGreaterThanOrEqual(0.75);
    expect(ratio, `${width}×${height}`).toBeLessThanOrEqual(0.85);
    const padding = await page.locator("main > section:not(:first-child)").evaluateAll(sections =>
      sections.flatMap(el => {
        const style = getComputedStyle(getComputedStyle(el).paddingTop !== "0px" ? el : el.firstElementChild!);
        return [parseFloat(style.paddingTop), parseFloat(style.paddingBottom)];
      })
    );
    expect(Math.min(...padding)).toBeGreaterThanOrEqual(width >= 1024 ? 128 : width >= 640 ? 96 : 80);
  }
});
