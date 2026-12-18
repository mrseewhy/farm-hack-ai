import { test, expect } from "@playwright/test";
import { signUp, uniqueEmail } from "./helpers";

/**
 * Authentication and access-control journeys.
 *
 * These run against a real database and the real auth routes; only the AI
 * provider and file storage are replaced by E2E_MODE.
 */

test("a new farmer can sign up, reach chat, and cannot open admin routes", async ({
  page,
}) => {
  await signUp(page, { email: uniqueEmail("farmer") });

  await expect(page).toHaveURL(/\/chat/);
  await expect(page.getByPlaceholder(/describe what you see/i)).toBeVisible();

  // Farmers must be redirected away from every admin route.
  await page.goto("/admin/dashboard");
  await expect(page).toHaveURL(/\/chat/);
});

test("signing up without the consent notice is rejected", async ({ request }) => {
  const response = await request.post("/api/auth/sign-up/email", {
    headers: { "content-type": "application/json" },
    data: {
      name: "No Consent",
      email: uniqueEmail("no-consent"),
      password: "FarmHack-e2e-2026",
    },
  });

  expect(response.ok()).toBe(false);
  const body = await response.text();
  expect(body.toLowerCase()).toContain("privacy");
});

test("a farmer can download a copy of their account data", async ({ page }) => {
  await signUp(page, { email: uniqueEmail("export") });
  await page.goto("/profile");

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: /download my data/i }).click();
  const download = await downloadPromise;

  expect(download.suggestedFilename()).toMatch(/farmhackai-export-.*\.json/);
  const stream = await download.createReadStream();
  let content = "";
  for await (const chunk of stream) content += chunk.toString();
  const exported = JSON.parse(content);
  expect(exported.account.email).toContain("@e2e.test");
  expect(Array.isArray(exported.conversations)).toBe(true);
});

test("native auth forms never default to GET", async ({ browser }) => {
  const page = await browser.newPage({ javaScriptEnabled: false });
  for (const path of ["/login", "/signup", "/forgot-password", "/reset-password"]) {
    await page.goto(path);
    await expect(page.locator("form")).toHaveAttribute("method", "post");
  }
  await page.close();
});

test("mixed-case signup records one consent, rejected duplicates add none", async ({
  page,
  request,
}) => {
  const email = uniqueEmail("MiXeD");
  await signUp(page, { email });
  const { Pool } = await import("pg");
  const db = new Pool({ connectionString: process.env.DATABASE_URL });
  const count = async () =>
    (
      await db.query(
        'select c.policy_version from user_consents c join "user" u on c.user_id=u.id where u.email=$1',
        [email.toLowerCase()]
      )
    ).rows;
  try {
    const { consentVersion } = await import("./helpers");
    await expect(count()).resolves.toEqual([{ policy_version: consentVersion }]);
    const duplicate = await request.post("/api/auth/sign-up/email", {
      headers: { "x-farmhack-consent": consentVersion },
      data: {
        email: email.toLowerCase(),
        password: "Example-test-2026",
        name: "Duplicate",
      },
    });
    expect(duplicate.ok()).toBe(false);
    await expect(count()).resolves.toEqual([{ policy_version: consentVersion }]);
  } finally {
    await db.end();
  }
});

test("a verification link and a single-use password reset work through the test mailbox", async ({
  page,
  browser,
}) => {
  const { readFile } = await import("node:fs/promises");
  const email = uniqueEmail("recover");
  const link = async (part: string) => {
    const lines = (await readFile(".next/test-mail.jsonl", "utf8"))
      .trim()
      .split("\n");
    return lines
      .map((line) => JSON.parse(line))
      .find((entry) => entry.email === email && entry.url.includes(part))?.url;
  };
  await signUp(page, { email });
  await page.goto("/profile");
  await expect(page.locator("form")).toHaveAttribute("method", "post");
  const verified = async () => {
    const session = await (await page.request.get("/api/auth/get-session")).json();
    expect(session.user.email).toBe(email);
    return session.user.emailVerified;
  };
  expect(await verified()).toBe(false);
  const verification = new URL(await link("verify-email"));
  expect(verification.origin).toBe(new URL(page.url()).origin);
  const verifier = await browser.newPage();
  await verifier.goto(verification.href);
  await expect.poll(verified).toBe(true);
  await verifier.close();
  const recovery = await browser.newPage();
  await recovery.goto("/login");
  await expect(
    recovery.getByRole("link", { name: /forgot password/i })
  ).toBeVisible();
  await recovery.getByRole("link", { name: /forgot password/i }).click();
  await expect(recovery).toHaveURL(/forgot-password/);
  await recovery.getByLabel(/email address/i).fill(email);
  await recovery.getByRole("button", { name: /send reset link/i }).click();
  await expect(recovery.getByRole("status")).toContainText("check your email");
  const reset = await link("/reset-password/");
  expect(new URL(reset).origin).toBe(new URL(page.url()).origin);
  await recovery.goto(reset);
  await expect(recovery.getByRole("heading", { name: "Reset password" })).toBeVisible();
  await expect(recovery.getByLabel("New password", { exact: true })).toHaveAttribute("minlength", "8");
  const password = "Temporary-example-updated-2026";
  await recovery.locator("input[type=password]").fill(password);
  await recovery.getByRole("button", { name: /reset password/i }).click();
  await expect(recovery.getByRole("heading", { name: "Password updated." })).toBeVisible();
  await expect(recovery).toHaveURL(/\/reset-password$/);
  await expect(recovery.locator("form")).toHaveCount(0);
  await page.goto("/profile");
  await expect(page).toHaveURL(/login/);
  await recovery.goto(reset);
  await expect(recovery).toHaveURL(/error=INVALID_TOKEN/);
  await expect(recovery.locator("form").getByRole("alert")).toContainText("expired or is invalid");
  await expect(recovery.getByLabel(/email address/i)).toBeVisible();
  await recovery.getByRole("link", { name: "Back to sign in" }).click();
  await expect(recovery).toHaveURL(/\/login$/);
  await expect(recovery.getByRole("button", { name: "Sign in" })).toBeEnabled();
  await recovery.getByLabel(/email address/i).fill(email);
  await recovery.getByLabel(/^password$/i).fill("FarmHack-e2e-2026");
  await recovery.getByRole("button", { name: /sign in/i }).click();
  await expect(recovery.locator("form").getByRole("alert")).toBeVisible();
  await recovery.getByLabel(/^password$/i).fill(password);
  await recovery.getByRole("button", { name: /sign in/i }).click();
  await expect(recovery).toHaveURL(/chat/);
  await recovery.close();
});
