import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { createRestaurant, registerAndVerify } from "./helpers";

/** The staff shell and the sign-in screens on a phone (375 to 412 px): no sideways scroll, bottom navigation, no violations. */
test("auth screens and the staff shell work on a phone", async ({ page }) => {
  for (const path of ["/sign-in", "/sign-up", "/forgot-password"]) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${path} scrolls sideways`).toBeLessThanOrEqual(0);
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(axe.violations.map((v) => `${path} ${v.id}`)).toEqual([]);
    // Inputs are at least 16px so the phone does not zoom in.
    const size = await page.locator("input").first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(size).toBeGreaterThanOrEqual(16);
  }

  await registerAndVerify(page, "phoneowner");
  await createRestaurant(page, "Phone Place");
  const bottom = page.getByRole("navigation", { name: "Main" }).last();
  await expect(bottom).toBeVisible();
  await expect(bottom.getByRole("link", { name: "Team" })).toBeVisible();
  for (const path of ["/app/dashboard", "/app/team", "/app/access", "/app/access/new", "/app/activity"]) {
    await page.goto(path);
    await expect(page.locator("main h1").first()).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${path} scrolls sideways`).toBeLessThanOrEqual(0);
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(axe.violations.map((v) => `${path} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
  }
  // Tap targets on the bottom navigation are at least 44px tall.
  const box = await bottom.getByRole("link").first().boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
});
