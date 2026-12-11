import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { textPdf } from "./textPdf";

/** Both projects share one database, so each uploads for its own section and its own (unused) room. */
const OWN = {
  mobile: { section: "BBA 42 A", label: "A", room: "PH2-408", course: "BBA901" },
  desktop: { section: "BBA 42 B", label: "B", room: "PH2-308", course: "BBA902" },
} as const;

async function signIn(page: Page, email: string) {
  await page.goto("/sign-in");
  await page.getByLabel("University email").fill(email);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Share your section's routine" })).toBeVisible();
}

test.describe("Routines", () => {
  test("a shared PDF reaches the section's routine after a moderator approves it", async ({ page }, info) => {
    const own = OWN[info.project.name as keyof typeof OWN];
    await signIn(page, `student-${info.project.name}@example.edu`);
    await page.goto("/routine");
    await page.getByLabel("Your section").selectOption({ label: `${own.section} (no routine yet)` });
    await page.getByRole("link", { name: "Upload this routine" }).click();
    await expect(page.getByLabel("Section", { exact: true })).toHaveValue(own.label);

    const lines = ["Sunday 08:30-10:00", "Monday 10:00-11:30", "Tuesday 11:30-13:00"].map((when) => `${when} ${own.course} ${own.label} ${own.room} MRK`);
    await page.locator("#routine-file").setInputFiles({ name: "routine.pdf", mimeType: "application/pdf", buffer: textPdf(lines) });
    await page.getByRole("button", { name: "Upload PDF" }).click();
    await page.getByRole("button", { name: /^Submit/ }).click({ timeout: 20_000 });
    await expect(page.getByText("A moderator will review it")).toBeVisible();

    await signIn(page, "moderator@example.edu");
    await page.goto("/admin");
    await page.getByRole("button", { name: new RegExp(own.section.replaceAll(" ", ".*")) }).click();
    await page.getByRole("button", { name: "Approve and publish" }).click();
    await expect(page.getByRole("button", { name: "Approve and publish" })).toBeHidden();

    await page.goto("/routine"); // the device still knows the section
    await expect(page.getByText(own.course)).toHaveCount(3);
  });

  test("Back leads from the map to the routine it was opened from", async ({ page }) => {
    await page.goto("/routine");
    await page.getByLabel("Your section").selectOption({ label: "CSE 55 A" });
    await page.getByRole("button", { name: /show on the map/ }).first().click();
    await expect(page.getByRole("complementary")).toBeVisible();
    await expect(page).toHaveURL(/[?&]r=\d+/);
    await page.goBack();
    await expect(page.getByRole("heading", { name: "My routine" })).toBeVisible();
  });

  test("Back closes the room on the list instead of leaving the app", async ({ page }) => {
    await page.goto("/list");
    await page.locator("ul li button, table tbody th button").filter({ visible: true }).first().click();
    await expect(page.getByRole("complementary")).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("complementary")).toBeHidden();
    await expect(page.getByRole("heading", { name: "Rooms" })).toBeVisible();
  });
});
