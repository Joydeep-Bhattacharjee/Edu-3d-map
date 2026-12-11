import { expect, test } from "@playwright/test";

const ROOM_BUTTONS = "ul li button, table tbody th button";

test.describe("Campus Twin smoke", () => {
  test("list view shows seeded rooms with a status", async ({ page }) => {
    await page.goto("/list");
    await expect(page.getByRole("heading", { name: "Rooms" })).toBeVisible();
    await expect(page.getByText(/^\d+ rooms$/)).toBeVisible();
    await expect(page.locator(ROOM_BUTTONS).filter({ visible: true }).first()).toBeVisible();
  });

  test("made-up data is labelled on every page", async ({ page }) => {
    for (const path of ["/", "/list", "/routine", "/upload", "/sign-in"]) {
      await page.goto(path);
      await expect(page.getByRole("note", { name: "Placeholder data" })).toBeVisible();
    }
  });

  test("opening a room shows its day and the free disclaimer", async ({ page }) => {
    await page.goto("/list");
    await page.locator(ROOM_BUTTONS).filter({ visible: true }).first().click();
    const panel = page.getByRole("complementary");
    await expect(panel).toBeVisible();
    await expect(panel.getByText(/not that the room is empty/)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
  });

  test("map page draws the 3D campus or falls back to the list", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("canvas").or(page.getByText(/cannot show the 3D map/))).toBeVisible({ timeout: 15_000 });
  });

  test("a moderator can sign in and open the staff area", async ({ page }) => {
    await page.goto("/sign-in");
    await page.getByLabel("University email").fill("moderator@example.edu");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { name: "Share your section's routine" })).toBeVisible();
    await page.goto("/admin");
    await expect(page.getByRole("link", { name: "Upload queue" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Semesters" })).toHaveCount(0);
  });

  test("shared links keep the chosen time", async ({ page }) => {
    await page.goto("/list?campus=main&date=2026-12-07&time=09:30");
    await expect(page.getByRole("button", { name: /Mon 7 Dec/ })).toBeVisible();
  });
});
