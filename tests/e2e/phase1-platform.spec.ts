import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { totpCode } from "../../src/lib/totp";
import { createRestaurant, registerAndVerify, signIn } from "./helpers";

/**
 * The Super Admin realm: its own sign-in with a one-time code, a directory of restaurants, and
 * read-only access that needs a written reason and is visible to the restaurant's owner.
 */
test.describe.configure({ mode: "serial" });

const platformEmail = process.env.E2E_PLATFORM_EMAIL ?? "";
const platformPassword = process.env.E2E_PLATFORM_PASSWORD ?? "";
const totpSecret = process.env.E2E_PLATFORM_TOTP_SECRET ?? "";
let ownerEmail = "";
const restaurant = `Spice Route ${Date.now().toString(36)}`;

test("a restaurant owner exists for the platform to look at", async ({ page }) => {
  ownerEmail = await registerAndVerify(page, "platformowner");
  await createRestaurant(page, restaurant);
});

test("the platform is closed without its own sign-in, and a staff session does not open it", async ({ page }) => {
  await page.goto("/platform");
  await expect(page).toHaveURL(/\/platform\/login/);
  await signIn(page, ownerEmail);
  await page.goto("/platform");
  await expect(page).toHaveURL(/\/platform\/login/);
  await page.goto("/app/dashboard");
  await expect(page.getByRole("heading", { name: restaurant })).toBeVisible();
});

test("the Super Admin signs in with a password and a code, and opens audited access", async ({ page, browser }) => {
  test.skip(!platformEmail, "Run with `pnpm e2e`, which creates a Super Admin for the run.");
  await page.goto("/platform/login");
  await expect(page.getByText("Kaleva Platform").first()).toBeVisible();
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);

  await page.getByLabel("Email").fill(platformEmail);
  await page.getByLabel("Password", { exact: true }).fill("not the right password");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The email or password is not right" })).toBeVisible();

  await page.getByLabel("Email").fill(platformEmail);
  await page.getByLabel("Password", { exact: true }).fill(platformPassword);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByLabel("One-time code")).toBeVisible();
  await page.getByLabel("One-time code").fill("000000");
  await page.getByRole("button", { name: "Sign in to the platform" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "That code is not right" })).toBeVisible();
  await page.getByLabel("One-time code").fill(totpCode(totpSecret));
  await page.getByRole("button", { name: "Sign in to the platform" }).click();
  await expect(page).toHaveURL(/\/platform$/);

  // The directory shows names and status only.
  const row = page.getByRole("row", { name: new RegExp(restaurant) });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: /Open support access/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Access ends in 60 minutes. This is recorded and the owner is told.");
  await dialog.getByLabel("Why do you need access?").fill("short");
  await dialog.getByRole("button", { name: "Open read-only access" }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await dialog.getByLabel("Why do you need access?").fill("Checking a report the owner asked about");
  await dialog.getByRole("button", { name: "Open read-only access" }).click();
  await expect(page).toHaveURL(/\/platform\/org\/.+\?grant=/);
  await expect(page.getByRole("heading", { name: restaurant })).toBeVisible();
  await expect(page.getByText("You can look but not change anything.")).toBeVisible();
  await expect(page.getByText("Outlets")).toBeVisible();

  // The owner sees the access in their activity, with the reason.
  const owner = await browser.newContext();
  const ownerPage = await owner.newPage();
  await signIn(ownerPage, ownerEmail);
  await ownerPage.goto("/app/activity");
  const changes = ownerPage.getByRole("list", { name: "Changes" });
  await expect(changes.getByText("Support access was opened")).toBeVisible();
  await changes.getByText("Support access was opened").click();
  await expect(ownerPage.getByText("Checking a report the owner asked about")).toBeVisible();
  await owner.close();

  // Ending access closes it, and the platform session ends on sign out.
  await page.getByRole("button", { name: "End access now" }).click();
  await expect(page).toHaveURL(/\/platform$/);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/platform\/login/);
  await page.goto("/platform");
  await expect(page).toHaveURL(/\/platform\/login/);
});
