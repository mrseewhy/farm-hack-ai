import { expect, test } from "@playwright/test";
import { signUpAdmin, uniqueAdminEmail } from "./helpers";

test("guidance edits become revisions, a stale editor is refused, and guidance can be retired", async ({ page, context }) => {
  test.skip(process.env.E2E_DISPOSABLE_DB !== "1", "Disposable local database required");
  await signUpAdmin(page, { email: uniqueAdminEmail() });
  await page.goto("/admin/guidance");
  const problem = "Revision test " + Date.now();
  const card = page.locator('[data-slot="card"]').filter({ hasText: problem });
  const dialog = page.getByRole("dialog");
  const publish = async () => {
    await card.getByRole("button", { name: "Send to review" }).click();
    await card.getByRole("button", { name: "Publish" }).click();
  };
  await page.getByRole("button", { name: "Create guidance article" }).click();
  for (const [name, value] of Object.entries({
    Problem: problem, Signs: "Pale spots", "Distinguishing questions": "When?", "Approved actions": "Inspect leaves",
    "Source publisher": "Fixture", "Source title": "Test source", "Source URL": "https://example.com/guide",
  })) await dialog.getByLabel(name, { exact: true }).fill(value);
  await dialog.getByRole("button", { name: "Create article" }).click();
  await publish();
  await dialog.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(card).toContainText("Published");

  // Two editors open the same published revision. The second must not win.
  const other = await context.newPage();
  await other.goto("/admin/guidance");
  const otherCard = other.locator('[data-slot="card"]').filter({ hasText: problem });
  await otherCard.getByRole("button", { name: "Edit" }).click();
  await other.getByRole("dialog").getByLabel("Signs", { exact: true }).fill("Second editor");

  await card.getByRole("button", { name: "Edit" }).click();
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Nothing was changed");
  await dialog.getByLabel("Signs", { exact: true }).fill("Brown spots");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(card).toContainText("Published: revision 1");
  await expect(card).toContainText("Draft: revision 2");

  await other.getByRole("dialog").getByRole("button", { name: "Save changes" }).click();
  await expect(other.getByRole("dialog").getByRole("alert")).toContainText("Someone else changed this guidance");
  await expect(other.getByRole("dialog").getByLabel("Signs", { exact: true })).toHaveValue("Second editor");
  await other.close();

  // The publisher sees what changes, also on a small phone.
  await page.setViewportSize({ width: 320, height: 680 });
  await publish();
  const changes = dialog.getByRole("region", { name: "Changes" });
  await expect(changes).toContainText("Before: Pale spots");
  await expect(changes).toContainText("After: Brown spots");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await dialog.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(card).toContainText("Revision 2");
  await card.getByText("Revision history").click();
  await expect(card).toContainText("Revision 1 · Superseded");

  await card.getByRole("button", { name: "Retire" }).click();
  await dialog.getByRole("button", { name: "Retire guidance" }).click();
  await expect(card).toContainText("Revision 2 · Retired");
  await expect(card.getByRole("button", { name: "Retire" })).toHaveCount(0);
  await expect(card.getByRole("button", { name: "Edit" })).toBeVisible();
});
