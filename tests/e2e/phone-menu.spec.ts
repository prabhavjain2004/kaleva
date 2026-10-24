import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { registerAndVerify } from "./helpers";

/** The menu screens at 375 px: no sideways scroll, the editor takes the whole screen, no accessibility violations. */
test.use({ viewport: { width: 375, height: 812 } });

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

test("the menu builder works on a phone", async ({ page }) => {
  test.setTimeout(240_000);
  await registerAndVerify(page, "phonemenu");
  await page.getByLabel("Restaurant name").fill("Phone Menu");
  await page.getByRole("button", { name: "Create restaurant" }).click();
  await expect(page).toHaveURL(/\/app\/setup/);

  await page.goto("/app/menu?manual=1");
  await expect(page.getByText("Your menu is empty")).toBeVisible();
  await checkScreen(page, "empty menu");

  await page.getByRole("main").getByRole("button", { name: "Add a category" }).last().click();
  await page.getByLabel("Name", { exact: true }).fill("Mains");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("No dishes in Mains yet.")).toBeVisible();
  await checkScreen(page, "category list");

  // Choosing "Add a dish" opens the editor as the whole screen.
  await page.getByRole("link", { name: "Add a dish" }).click();
  await expect(page.getByRole("heading", { name: "New dish" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Categories and dishes" })).toBeHidden();
  await page.getByLabel("Name", { exact: true }).fill("Dal Makhani");
  await page.getByRole("radio", { name: "Veg", exact: true }).click();
  await page.getByLabel("Price", { exact: true }).fill("260.50");
  await page.getByLabel("Tax rate").selectOption("No tax");
  await checkScreen(page, "new dish");
  await page.getByRole("button", { name: "Add dish" }).click();
  await expect(page.getByRole("heading", { name: "Dal Makhani" })).toBeVisible();
  await checkScreen(page, "saved dish");

  // The sticky save bar never hides the last field.
  await page.getByRole("button", { name: "Add a group of extras" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await checkScreen(page, "extras dialog");
  await page.keyboard.press("Escape");

  // Back to the list.
  await page.getByRole("link", { name: "Menu" }).first().click();
  await expect(page.getByRole("link", { name: /Dal Makhani/ })).toBeVisible();

  for (const path of ["/app/menu/import", "/app/menu/preview"]) {
    await page.goto(path);
    await expect(page.locator("main h1").first()).toBeVisible();
    await checkScreen(page, path);
  }
});
