import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { registerAndVerify } from "./helpers";

/**
 * Phase 3 journey: an owner builds a menu with sizes, extras, a photo, sold out, times, preview, history, import and
 * export, then features a dish on the public page.
 */
async function noViolations(page: Page, label: string) {
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    axe.violations.map(
      (v) => `${label} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`,
    ),
  ).toEqual([]);
}

const photo = (color = "#c0392b") =>
  sharp({ create: { width: 1000, height: 750, channels: 3, background: color } })
    .png()
    .toBuffer();

test("an owner builds a complete menu", async ({ page }) => {
  test.setTimeout(300_000);
  await registerAndVerify(page, "menuowner");
  await page.getByLabel("Restaurant name").fill("Spice Route");
  await page.getByRole("button", { name: "Create restaurant" }).click();
  await expect(page).toHaveURL(/\/app\/setup/);

  // An empty menu offers photos or a PDF first, and adding dishes by hand as a choice.
  await page.goto("/app/menu");
  await expect(page.getByRole("heading", { level: 1, name: "Menu" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Upload photos or a PDF" })).toBeVisible();
  await page.getByRole("button", { name: "I want to add my menu manually" }).click();
  await expect(page.getByText("Your menu is empty")).toBeVisible();
  await noViolations(page, "empty menu");

  // Add a category.
  await page.getByRole("main").getByRole("button", { name: "Add a category" }).last().click();
  await page.getByLabel("Name", { exact: true }).fill("Starters");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page).toHaveURL(/category=/);
  await expect(page.getByText("No dishes in Starters yet.")).toBeVisible();

  // Add a dish with a photo and two sizes.
  await page.getByRole("link", { name: "Add a dish" }).click();
  await expect(page.getByRole("heading", { name: "New dish" })).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("Paneer Tikka");
  await page.getByRole("radio", { name: "Veg", exact: true }).click();
  await page.getByLabel("Price", { exact: true }).fill("180");
  await page.getByLabel("Tax rate").selectOption("No tax");
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles({ name: "tikka.png", mimeType: "image/png", buffer: await photo() });
  await expect(page.getByRole("dialog", { name: "Position the dish photo" })).toBeVisible();
  await page.getByRole("button", { name: "Use this dish photo" }).click();
  await expect(page.getByAltText("Current dish photo")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Add a size" }).click();
  await page.getByLabel("Size 1 name").fill("Half");
  await page.getByLabel("Size 2 name").fill("Full");
  await page.getByLabel("Full price").fill("320");
  await noViolations(page, "new dish");
  await page.getByRole("button", { name: "Add dish" }).click();
  await expect(page).toHaveURL(/item=/);
  await expect(page.getByRole("heading", { name: "Paneer Tikka" })).toBeVisible();
  await expect(page.getByText("Not published").first()).toBeVisible();

  // A price is required before publishing.
  await page.getByRole("switch", { name: "Published" }).click();
  await expect(page.getByText("Published. Customers can see this now.")).toBeVisible();
  await expect(page.getByText("Published", { exact: true }).first()).toBeVisible();

  // The setup checklist notices the published dish.
  await page.goto("/app/dashboard");
  await expect(page.getByText("Setup 3 of 7")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Paneer Tikka" })).toBeVisible();

  // Extras: a group with a priced choice.
  await page.getByRole("button", { name: "Add a group of extras" }).click();
  await page.getByLabel("Group name").fill("Dips");
  await page.getByLabel("Choice 1 name").fill("Mint chutney");
  await page.getByLabel("Choice 1 extra price").fill("10");
  await expect(page.getByText("Optional. Choose any number.").first()).toBeVisible();
  await page.getByRole("button", { name: "Save group" }).click();
  await expect(page.getByRole("button", { name: "Edit Dips" })).toBeVisible();

  // Make the extra required: the summary says so in words.
  await page.getByRole("button", { name: "Edit Dips" }).click();
  await page.getByRole("switch", { name: "Customers must choose" }).click();
  await expect(page.getByText("Required. Choose at least 1.").first()).toBeVisible();
  await page.getByLabel("Choose at most").fill("1");
  await expect(page.getByText("Required. Choose 1.").first()).toBeVisible();
  await page.getByLabel("Choose at least").fill("3");
  await page.getByRole("button", { name: "Save group" }).click();
  await expect(page.getByText(/more than you offer/)).toBeVisible();
  await page.getByLabel("Choose at least").fill("1");
  await page.getByRole("button", { name: "Save group" }).click();
  await expect(page.getByText("Required. Choose 1.").first()).toBeVisible();

  // Sold out today shows in the list.
  await page.getByRole("switch", { name: "Sold out today" }).click();
  await expect(
    page.getByRole("link", { name: /Paneer Tikka/ }).getByText("Sold out"),
  ).toBeVisible();

  // Times.
  await page.getByRole("switch", { name: "Only available at certain times" }).click();
  await page.getByRole("button", { name: "Save times" }).click();
  await expect(page.getByText(/Paneer Tikka: Every day, 7:00 am to 11:00 am/)).toBeVisible();
  await noViolations(page, "saved dish");

  // Preview shows the dish, the sold out mark and the banner.
  await page.goto("/app/menu/preview");
  await expect(page.getByText("Preview. Customers cannot see unpublished items.")).toBeVisible();
  await expect(page.getByText("Paneer Tikka", { exact: true })).toBeVisible();
  await noViolations(page, "preview");

  // History lists who did what.
  await page.goto("/app/menu");
  await page.getByRole("button", { name: "History" }).first().click();
  await expect(page.getByRole("dialog")).toContainText("Published: Paneer Tikka");
  await expect(page.getByRole("dialog")).toContainText("Asha Rao");
  await page.keyboard.press("Escape");

  // Import: a file with a bad row imports nothing and says which row.
  await page.goto("/app/menu/import");
  await expect(page.getByRole("heading", { level: 1, name: "Import a menu" })).toBeVisible();
  await noViolations(page, "import");
  const header = "category,item,description,dietary_mark,variant,price,tax_rate";
  const bad = [
    header,
    "Mains,Dal Makhani,,veg,Regular,260,No tax",
    "Mains,Butter Chicken,,non-veg,Regular,,No tax",
  ].join("\n");
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: "menu.csv", mimeType: "text/csv", buffer: Buffer.from(bad) });
  await expect(page.getByText("Row 3:")).toBeVisible();
  await expect(page.getByText("price is missing.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Import \d+ item/ })).toBeDisabled();
  const good = [
    header,
    "Mains,Dal Makhani,,veg,Regular,260,No tax",
    "Mains,Butter Chicken,,non-veg,Regular,380.50,No tax",
  ].join("\n");
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: "menu.csv", mimeType: "text/csv", buffer: Buffer.from(good) });
  await expect(page.getByText("2 dishes found, no problems.")).toBeVisible();
  await page.getByRole("button", { name: "Import 2 items" }).click();
  await expect(page.getByRole("heading", { name: "2 dishes imported" })).toBeVisible();
  await page.getByRole("link", { name: "Go to the menu" }).click();
  await expect(page.getByRole("link", { name: "Mains" }).first()).toBeVisible();

  // Export downloads the whole menu.
  const exported = await page.request.get("/app/menu/export");
  expect(exported.status()).toBe(200);
  expect(exported.headers()["content-type"]).toContain("text/csv");
  const text = await exported.text();
  expect(text).toContain("Paneer Tikka");
  expect(text).toContain("Butter Chicken");

  // Featured dishes and the logo on the public page.
  await page.goto("/app/settings/public-page");
  await expect(page.getByRole("heading", { name: "Featured dishes" })).toBeVisible();
  await expect(page.getByText("0 of 8 chosen")).toBeVisible();
  await page.getByRole("button", { name: "Add Paneer Tikka" }).click();
  await expect(page.getByText("1 of 8 chosen")).toBeVisible();
  await page.getByRole("button", { name: "Save featured dishes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" }).first()).toBeVisible();
  await page.reload();
  await expect(page.getByText("1 of 8 chosen")).toBeVisible();

  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: await photo("#2980b9") });
  await page.getByRole("button", { name: "Use this logo" }).click();
  await expect(page.getByAltText("Current logo")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Save public page" }).click();
  await page.reload();
  await expect(page.getByAltText("Current logo")).toBeVisible();
  await noViolations(page, "public page settings");
});
