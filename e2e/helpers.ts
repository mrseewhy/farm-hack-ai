import { expect, type Page } from "@playwright/test";
import { CONSENT_POLICY_VERSION } from "../lib/consent";

/**
 * Shared Playwright helpers.
 *
 * Accounts are unique per run so a reused local database does not collide, and
 * every signup sends the consent policy version, exactly as the real form does.
 *
 * The admin domain is promoted only when `E2E_MODE=1` and Next is running in
 * development (see `lib/e2e.ts`), so this cannot create an admin in production.
 */
export const E2E_ADMIN_DOMAIN = "admin.e2e.test";

export function uniqueEmail(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 10_000)}@e2e.test`;
}

export function uniqueAdminEmail(): string {
  return `admin-${Date.now()}-${Math.floor(Math.random() * 10_000)}@${E2E_ADMIN_DOMAIN}`;
}

async function waitForHydration(page: Page): Promise<void> {
  // React attaches its fiber/props markers to real DOM nodes once hydration
  // completes. Without this wait, a fast Playwright run can click submit before
  // the handler is attached, and the browser performs a native GET submit.
  await page.waitForFunction(
    () => {
      const target = document.querySelector("form") ?? document.body;
      return Object.keys(target).some(
        (key) =>
          key.startsWith("__reactFiber") || key.startsWith("__reactProps")
      );
    },
    undefined,
    { timeout: 30_000 }
  );
}

async function fillSignup(
  page: Page,
  options: { email: string; name?: string; password?: string }
): Promise<void> {
  const password = options.password ?? "Vunata-e2e-2026";
  await page.goto("/signup");
  await waitForHydration(page);
  await page.getByLabel(/full name/i).fill(options.name ?? "E2E Farmer");
  await page.getByLabel(/email address/i).fill(options.email);
  await page.getByLabel(/^password$/i).fill(password);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: /create account/i }).click();
}

export async function signUp(
  page: Page,
  options: { email: string; name?: string; password?: string }
): Promise<void> {
  await fillSignup(page, options);
  await page.waitForURL(/\/chat/, { timeout: 45_000 });
}

export async function signUpAdmin(
  page: Page,
  options: { email: string; name?: string; password?: string }
): Promise<void> {
  await fillSignup(page, options);
  await page.waitForURL(/\/admin\/dashboard/, { timeout: 45_000 });
}

type Invitation = { link: string; code: string };

/** Read the link and code shown once to staff. */
export async function readInvitation(page: Page): Promise<Invitation> {
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Send the invitation" })).toBeVisible();
  const [link, code] = await dialog.locator("code").allInnerTexts();
  await dialog.getByRole("button", { name: "Done" }).click();
  return { link, code };
}

/** Invite someone from the open Farmers or Admins page. */
export async function invite(
  page: Page, name: string, email: string, role: "farmer" | "manager" | "admin" = "farmer"
): Promise<Invitation> {
  const button = role === "farmer" ? "Invite farmer" : "Invite staff member";
  await page.getByRole("button", { name: button }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Full name").fill(name);
  await dialog.getByLabel("Email address").fill(email);
  if (role !== "farmer") await dialog.getByLabel("Role").selectOption(role);
  await dialog.getByRole("button", { name: button }).click();
  const invitation = await readInvitation(page);
  await expect(page.locator("main li").filter({ hasText: email })).toContainText("Waiting to join");
  return invitation;
}

/** Use an invitation as the person who received it. */
export async function join(page: Page, { link, code }: Invitation, password: string): Promise<void> {
  await page.goto(link);
  await waitForHydration(page);
  await page.getByLabel("Six-digit code").fill(code);
  await page.getByLabel("Choose a password").fill(password);
  await page.getByRole("checkbox", { name: /I agree to the collection/ }).check();
  await page.getByRole("button", { name: "Join" }).click();
  await page.waitForURL(/\/(chat|admin\/dashboard)$/);
}

/** Answer the question shown when a message names a crop that was not chosen. */
export async function answerCrop(page: Page, name: string): Promise<void> {
  await page.getByRole("group", { name: "Which plant is it?" })
    .getByRole("button", { name, exact: true }).click();
}

/** Open the composer, send one symptom description, and wait for the reply. */
export async function sendSymptom(page: Page, text: string, crop?: string): Promise<void> {
  await waitForHydration(page);
  const composer = page.getByPlaceholder(/describe what you see/i);
  await composer.fill(text);
  await page.getByRole("button", { name: /send message/i }).click();
  if (crop) await answerCrop(page, crop);
  await expect(page.getByText(/observed signs/i).first()).toBeVisible({
    timeout: 60_000,
  });
}

export const consentVersion = CONSENT_POLICY_VERSION;
