import { randomBytes } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { registerAndVerify } from "./helpers";

/**
 * Public and customer-facing pages at 375 px (iPhone SE / small mobile):
 * no sideways scroll, readable typography, and clean WCAG accessibility.
 */
test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });

async function checkScreen(page: Page, label: string) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `${label} scrolls sideways`).toBeLessThanOrEqual(0);
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    axe.violations.map(
      (v) => `${label} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`,
    ),
  ).toEqual([]);
}

test("public pages and reader fit 375px mobile screens cleanly", async ({ page }) => {
  test.setTimeout(240_000);

  // 1. Static public pages
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Sign in" }).first()).toBeVisible();
  await checkScreen(page, "landing page");

  await page.goto("/scan");
  await expect(page.getByText("Kaleva needs your camera to scan the table code. Nothing is recorded.")).toBeVisible();
  await checkScreen(page, "scan intro");

  await page.goto("/privacy");
  await expect(page.getByRole("heading", { level: 1, name: "Privacy notice" })).toBeVisible();
  await checkScreen(page, "privacy");

  await page.goto("/terms");
  await expect(page.getByRole("heading", { level: 1, name: "Terms of use" })).toBeVisible();
  await checkScreen(page, "terms");

  await page.goto("/t/AAAAAAAAAAAAAAAAAAAAAA");
  await expect(page.getByRole("heading", { name: "This QR code is not working." })).toBeVisible();
  await checkScreen(page, "invalid code");

  // 2. Set up a restaurant with a handle and published dishes
  const handle = `pw-phone-${randomBytes(3).toString("hex")}`;
  await registerAndVerify(page, "phonepub");
  await page.getByLabel("Restaurant name").fill("Bistro 375");
  await page.getByRole("button", { name: "Create restaurant" }).click();
  await expect(page).toHaveURL(/\/app\/setup/);
  await page.getByText("Café", { exact: true }).click();
  await page.getByLabel("Your page address").fill(handle);
  await expect(page.getByText("Available", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Outlet details" })).toBeVisible();

  await page.goto("/app/settings/public-page");
  await page.getByRole("switch", { name: "Show my public page" }).click();
  await page.getByLabel("Tagline").fill("Fresh brews and artisan bakes");
  await page.getByRole("button", { name: "Save public page" }).click();
  await expect(page.getByText("Public page saved.")).toBeVisible();

  // Add a category and published dish
  await page.goto("/app/menu?manual=1");
  await page.getByRole("main").getByRole("button", { name: "Add a category" }).last().click();
  await page.getByLabel("Name", { exact: true }).fill("Beverages");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("No dishes in Beverages yet.")).toBeVisible();

  await page.getByRole("link", { name: "Add a dish" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Filter Coffee");
  await page.getByRole("radio", { name: "Veg", exact: true }).click();
  await page.getByLabel("Price", { exact: true }).fill("90");
  await page.getByLabel("Tax rate").selectOption("No tax");
  await page.getByRole("button", { name: "Add dish" }).click();
  await expect(page.getByRole("heading", { name: "Filter Coffee" })).toBeVisible();

  await page.getByRole("switch", { name: "Published" }).click();
  await expect(page.getByText("Guests can see it.")).toBeVisible();
  await expect(page.getByRole("switch", { name: "Published" })).toBeChecked();

  // 3. Visit the public page at 375px
  await page.goto(`/${handle}`);
  await expect(page.getByRole("heading", { level: 1, name: "Bistro 375" })).toBeVisible();
  await expect(page.getByText("Fresh brews and artisan bakes")).toBeVisible();
  await expect(page.getByText("Filter Coffee").first()).toBeVisible();
  await checkScreen(page, "restaurant public page");
});
