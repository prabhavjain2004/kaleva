import { randomBytes } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { registerAndVerify } from "./helpers";

/**
 * Phase 2 exit gate: a brand-new owner registers, sets an outlet and tables, claims a handle, prints QR codes and reaches
 * a checklist that is complete except the menu and the test order.
 */
async function noViolations(page: Page, label: string) {
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(axe.violations.map((v) => `${label} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
}

test("a new owner finishes setup and reaches a checklist that waits only for the menu and the test order", async ({ page }) => {
  const handle = `pw-${randomBytes(4).toString("hex")}`;
  await registerAndVerify(page, "setupowner");
  await expect(page).toHaveURL(/\/app\/new/);
  await page.getByLabel("Restaurant name").fill("Spice Route");
  await page.getByRole("button", { name: "Create restaurant" }).click();

  // Step 1: about the restaurant and the page address.
  await expect(page).toHaveURL(/\/app\/setup/);
  await expect(page.getByRole("heading", { level: 1, name: "About your restaurant" })).toBeVisible();
  await noViolations(page, "setup about");
  await page.getByText("Café", { exact: true }).click();
  const address = page.getByLabel("Your page address");
  await address.fill(handle.toUpperCase());
  await expect(page.getByText("Addresses are not case sensitive")).toBeVisible();
  await expect(page.getByText("Available", { exact: true })).toBeVisible();
  // A reserved word is refused with a reason.
  await address.fill("app");
  await expect(page.getByText(/Not allowed/)).toBeVisible();
  await address.fill(handle);
  await expect(page.getByText("Available", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();

  // Progress is saved: leaving and coming back resumes at the next step.
  await expect(page.getByRole("heading", { level: 1, name: "Outlet details" })).toBeVisible();
  await page.goto("/app/dashboard");
  await page.goto("/app/setup");
  await expect(page.getByRole("heading", { level: 1, name: "Outlet details" })).toBeVisible();

  // Step 2: outlet details and opening hours.
  await page.getByLabel("City").fill("Pune");
  await page.getByRole("button", { name: "Open every day, 9:00 am to 11:00 pm" }).click();
  await expect(page.getByText("9:00 am to 11:00 pm").first()).toBeVisible();
  await noViolations(page, "setup outlet");
  await page.getByRole("button", { name: "Continue" }).click();

  // Step 3: kitchen, several counters, order confirmation stays on.
  await expect(page.getByRole("heading", { level: 1, name: "Kitchen" })).toBeVisible();
  await page.getByText("Several counters", { exact: true }).click();
  await expect(page.getByLabel("Coffee bar")).toBeChecked();
  await expect(page.getByText(/On: new customer orders wait/)).toBeVisible();
  await noViolations(page, "setup kitchen");
  await page.getByRole("button", { name: "Continue" }).click();

  // Step 4: tables are created with their QR codes.
  await expect(page.getByRole("heading", { level: 1, name: "Tables" })).toBeVisible();
  await page.getByLabel("How many tables?").fill("4");
  await page.getByLabel("Area (optional)").fill("Indoor");
  // Tables need not all seat the same: a second row, numbered straight on, with its own seats.
  await page.getByRole("button", { name: "Add another size" }).click();
  await page.getByLabel("How many more tables?").fill("2");
  await page.getByLabel("Seats at each").last().fill("6");
  await expect(page.getByText("6 tables, 28 seats")).toBeVisible();
  await expect(page.getByText("Table 5 to Table 6")).toBeVisible();
  await noViolations(page, "setup tables");
  await page.getByRole("button", { name: "Create tables" }).click();

  // Step 5: tax. Not registered means no tax lines, so the prices question is not asked until the answer is Yes.
  await expect(page.getByRole("heading", { level: 1, name: "Taxes" })).toBeVisible();
  await expect(page.getByText("Do your menu prices include tax?")).toHaveCount(0);
  // A bad GSTIN is explained next to the field, then a good one is accepted.
  await page.getByText("Yes", { exact: true }).click();
  await page.getByLabel("Legal name on the registration").fill("Spice Route LLP");
  await page.getByLabel("GSTIN").fill("27AAPFU0939F1ZX");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText(/does not match|check character|GSTIN/i).first()).toBeVisible();
  await page.getByLabel("GSTIN").fill("27aapfu0939f1zv");
  await page.getByText("No, tax is added at billing").click();
  await expect(page.getByText("A Rs 100 item shows as Rs 100 and tax is added at billing.")).toBeVisible();
  await noViolations(page, "setup taxes");
  await page.getByRole("button", { name: "Continue" }).click();

  // Step 6: menu. It is needed to go live, so there is no skip and no Continue until a dish is published.
  await expect(page.getByRole("heading", { level: 1, name: "Menu" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Upload photos or a PDF" })).toBeVisible();
  await expect(page.getByRole("link", { name: "I want to add my menu manually" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Skip for now" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Continue" })).toHaveCount(0);
  await noViolations(page, "setup menu");

  // Step 7: team, just me. The stepper reopens any step, so we can answer it before the menu is built.
  await page.getByRole("link", { name: "Team" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Team" })).toBeVisible();
  await page.getByText("Just me", { exact: true }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  // Only the menu is left, so setup sends us back to it.
  await expect(page).toHaveURL(/\/app\/setup\?step=menu/);
  await page.goto("/app/dashboard");

  // The checklist is complete except the menu and the test order.
  await expect(page.getByText("Setup 6 of 8")).toBeVisible();
  // Phase 3 made the menu item real: only the test order still says "Coming soon".
  await expect(page.getByText("Coming soon")).toHaveCount(1);
  await noViolations(page, "dashboard checklist");
});

test("settings, tables and QR codes work for the owner", async ({ page }) => {
  const handle = `pw-${randomBytes(4).toString("hex")}`;
  await registerAndVerify(page, "settingsowner");
  await page.getByLabel("Restaurant name").fill("Tandoor House");
  await page.getByRole("button", { name: "Create restaurant" }).click();
  await expect(page).toHaveURL(/\/app\/setup/);

  // Restaurant settings: the page address, with the redirect note once one exists.
  await page.goto("/app/settings");
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  await page.getByLabel("Your page address").fill(handle);
  await expect(page.getByText("Available", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Save address" }).click();
  await expect(page.getByText(new RegExp(`Your page address is now /${handle}`))).toBeVisible();
  await expect(page.getByText(/old address keeps working/i).first()).toBeVisible();
  await noViolations(page, "settings restaurant");

  // Ordering: the confirmation switch is on by default and can be turned off by an Admin.
  await page.goto("/app/settings/ordering");
  const confirm = page.getByRole("switch", { name: /Staff confirm orders/ });
  await expect(confirm).toBeChecked();
  await confirm.click();
  await expect(page.getByLabel("Alert the manager after (minutes)")).toHaveCount(0);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/Ordering settings saved/)).toBeVisible();
  await noViolations(page, "settings ordering");

  // Billing and tax: not registered, so no prices question. Turning GST on asks for the details and the prices question.
  await page.goto("/app/settings/billing");
  await expect(page.getByText("Do your menu prices include tax?")).toHaveCount(0);
  await expect(page.getByText("Menu prices and tax")).toHaveCount(0);
  await page.getByText("Yes", { exact: true }).click();
  await expect(page.getByText("Do your menu prices include tax?")).toBeVisible();
  await page.getByLabel("Legal name on the registration").fill("Tandoor House LLP");
  await page.getByLabel("GSTIN").fill("27aapfu0939f1zv");
  await page.getByText("Yes, prices include tax").click();
  await page.getByRole("button", { name: "Save GST details" }).click();
  await expect(page.getByText(/GST details saved/)).toBeVisible();
  // Now registered: the prices card for the outlet is there, and the warning on change says prices do not change.
  await page.getByText("Menu prices exclude tax", { exact: true }).click();
  await expect(page.getByText(/Your menu prices will not change/)).toBeVisible();
  await page.getByRole("button", { name: "Save tax setting" }).click();
  await expect(page.getByText(/This affects new orders only/).first()).toBeVisible();
  await noViolations(page, "settings billing");

  // Outlet and hours.
  await page.goto("/app/settings/outlets");
  await page.getByLabel("City").fill("Mumbai");
  await page.getByRole("button", { name: "Save" }).first().click();
  await expect(page.getByText("Outlet details saved.")).toBeVisible();
  await noViolations(page, "settings outlets");

  // Public page editor with a live preview.
  await page.goto("/app/settings/public-page");
  await page.getByLabel("Tagline").fill("Smoke and spice");
  await expect(page.getByLabel("Preview of your public page").getByText("Smoke and spice")).toBeVisible();
  await page.getByRole("button", { name: "Save public page" }).click();
  await expect(page.getByText("Public page saved.")).toBeVisible();
  await noViolations(page, "settings public page");

  // Tables: add many, then QR actions.
  await page.goto("/app/tables");
  await page.getByRole("tab", { name: /QR & Table Setup/ }).click();
  await expect(page.getByText("No tables yet")).toBeVisible();
  await page.getByRole("button", { name: "Add tables" }).first().click();
  await page.getByLabel("Last number").fill("4");
  await page.getByRole("dialog").getByRole("button", { name: "Add tables" }).click();
  await expect(page.getByText("Table 4", { exact: true })).toBeVisible();
  await noViolations(page, "tables");

  await page.getByRole("button", { name: "QR code" }).first().click();
  const image = page.getByRole("img", { name: /QR code for Table/ });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  const stranger = await page.request.get("/app/tables/qr-zip?branchId=00000000-0000-7000-8000-000000000000");
  expect(stranger.status()).toBe(404);
  await page.getByRole("button", { name: "Replace code" }).click();
  await expect(page.getByText(/New QR code ready/)).toBeVisible();
  await page.keyboard.press("Escape");

  // Print sheet: one card per table, no app chrome when printed.
  await page.goto("/app/tables/print");
  await expect(page.locator(".qr-card")).toHaveCount(4);
  await expect(page.getByText("Scan to order").first()).toBeVisible();
  await noViolations(page, "print sheet");
});

test("the wizard and the tables screen fit a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await registerAndVerify(page, "phonesetup");
  await page.getByLabel("Restaurant name").fill("Chai Point");
  await page.getByRole("button", { name: "Create restaurant" }).click();
  await expect(page).toHaveURL(/\/app\/setup/);
  for (const path of ["/app/setup", "/app/settings", "/app/settings/outlets", "/app/settings/public-page", "/app/tables"]) {
    await page.goto(path);
    await expect(page.locator("main h1").first()).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${path} scrolls sideways`).toBeLessThanOrEqual(0);
    await noViolations(page, path);
  }
  // The stepper is a compact bar on a phone.
  await page.goto("/app/setup");
  await expect(page.getByRole("progressbar", { name: "Setup progress" })).toBeVisible();
});
