import { createHmac, randomBytes } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { Client } from "pg";
import { guestKey } from "../lib/guest-limit";
import { chatReference } from "../lib/public-id";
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
  await setUpSecondStep(page, options.email, options.password ?? "Vunata-e2e-2026");
}

/** Setup keys by account, as if each person had an authenticator app. */
const authenticators = new Map<string, string>();

/** The code an authenticator app would show now. */
export function currentCode(email: string): string {
  const bits = [...authenticators.get(email)!].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("");
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const mac = createHmac("sha1", Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)))).update(counter).digest();
  return String((mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1e6).padStart(6, "0");
}

/** The team must do this before opening the dashboard. Returns the recovery codes. */
export async function setUpSecondStep(page: Page, email: string, password: string): Promise<string[]> {
  await page.waitForURL(/\/two-step$/, { timeout: 45_000 });
  await waitForHydration(page);
  await page.getByLabel("Your password").fill(password);
  await page.getByRole("button", { name: "Continue" }).click();
  authenticators.set(email, await page.getByLabel("Setup key").innerText());
  await page.getByLabel("Six-digit code from the app").fill(currentCode(email));
  await page.getByRole("button", { name: "Turn on" }).click();
  const list = page.getByRole("list", { name: "Recovery codes" }).getByRole("listitem");
  await expect(list).toHaveCount(10);
  const codes = await list.allInnerTexts();
  await page.getByRole("checkbox", { name: "I have saved these codes" }).check();
  await page.getByRole("button", { name: "Go to the dashboard" }).click();
  await page.waitForURL(/\/admin\/dashboard$/, { timeout: 45_000 });
  return codes;
}

/** Enter the current code after the password was accepted. */
export async function enterCode(page: Page, email: string): Promise<void> {
  await page.getByLabel("Six-digit code").fill(currentCode(email));
  await page.getByRole("button", { name: "Continue" }).click();
}

type Invitation = { link: string; code: string };

/** Read the link and code shown once to staff. */
export async function readInvitation(page: Page): Promise<Invitation> {
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: /^Send the (invitation|reset link)$/ })).toBeVisible();
  const [link, code] = await dialog.locator("code").allInnerTexts();
  await dialog.getByRole("button", { name: "Done" }).click();
  return { link, code };
}

/** Invite someone from the open Farmers or Admins page. */
export async function invite(
  page: Page, name: string, email: string, role: "farmer" | "reviewer" | "manager" | "admin" = "farmer"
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
  await page.waitForURL(/\/(chat|two-step)$/);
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

/** A small photo carrying made-up private details, taken with the phone on its side. */
export async function taggedPhoto() {
  const { default: sharp } = await import("sharp");
  const buffer = await sharp("evaluation/images/tomato-leaf-late-blight-cc0.jpg").resize(800, 600, { fit: "cover" }).jpeg()
    .withMetadata({ orientation: 6 })
    .withExif({ IFD0: { Make: "SECRET-PHONE", Orientation: "6" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "9/1 4/1 0/1" } }).toBuffer();
  const { exif, orientation } = await sharp(buffer).metadata();
  expect([exif!.includes("SECRET-PHONE"), orientation]).toEqual([true, 6]);
  return { name: "secret-farm-location.jpg", mimeType: "image/jpeg", buffer };
}

/** The stored file holds the picture, upright, and nothing else. */
export async function expectCleanPhoto(page: Page, address: string) {
  const { default: sharp } = await import("sharp");
  expect(address).toMatch(/^\/api\/photos\/[0-9a-f-]{36}$/);
  const stored = await (await page.request.get(address)).body();
  const { width, height, exif, orientation } = await sharp(stored).metadata();
  expect({ width, height, exif, orientation }).toEqual({ width: 600, height: 800, exif: undefined, orientation: undefined });
  expect(stored.includes("SECRET-PHONE")).toBe(false);
}

/** An address on a connection of its own. Guests are counted by the first half of it. */
export function testIp(): string {
  return `2001:db8:${randomBytes(4).toString("hex").match(/.{4}/g)!.join(":")}::1`;
}

/** The code stored in place of that address. */
export const networkKey = (ip: string): string => guestKey(ip)!;

/**
 * Delete the chats made since this was called. GitHub runs every test in one
 * database, and an open case left behind pushes later ones off the staff list.
 */
export async function chatCleanup(db: { query: (text: string, values?: unknown[]) => Promise<{ rows: { id: number }[] }> }) {
  const { rows: [{ id }] } = await db.query("select coalesce(max(id), 0)::int id from conversations");
  return () => db.query("delete from conversations where id > $1", [id]);
}

const lookUp = async (text: string, value: unknown) => {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    return (await client.query(text, [value])).rows[0].found;
  } finally {
    await client.end();
  }
};
/** The row number behind the chat this page shows. Only tests may know it. */
export const chatNumber = async (page: Page): Promise<number> =>
  lookUp("select id as found from conversations where public_id = $1", page.url().split("/").at(-1));
/** What a row is called in links. */
export const publicId = async (table: "conversations" | "messages" | "message_images", id: number): Promise<string> =>
  lookUp(`select public_id as found from ${table} where id = $1`, id);
/** What staff see, such as "A1B2-C3D4". */
export const reference = async (chat: number) => chatReference(await publicId("conversations", chat));
/** The link to one answer on the staff pages. */
export const reviewLink = async (answer: number): Promise<string> => lookUp(`select '/admin/review/' || c.public_id || '?answer=' || m.public_id as found
  from assessments a join conversations c on c.id = a.conversation_id join messages m on m.id = a.message_id where a.id = $1`, answer);
