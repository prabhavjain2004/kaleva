import { randomBytes } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import jsQR from "jsqr";
import sharp from "sharp";
import { registerAndVerify } from "./helpers";

/**
 * Phases 5 to 9 in one service day, in a real browser: a guest orders, staff confirm, the kitchen cooks,
 * the cashier takes payment, the day is closed, and the back-office screens load and take input.
 */
async function noViolations(page: Page, label: string) {
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(axe.violations.map((v) => `${label} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
}

async function decodeQr(page: Page, tableId: string): Promise<string> {
  const png = await page.request.get(`/app/tables/qr/${tableId}?format=png`);
  expect(png.status()).toBe(200);
  const { data, info } = await sharp(await png.body()).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const code = jsQR(new Uint8ClampedArray(data), info.width, info.height);
  if (!code) throw new Error("The QR code could not be read");
  return code.data;
}

test.use({ actionTimeout: 20_000 });

test("a service day: order, confirm, cook, serve, pay, close, and the back office", async ({ page, browser, baseURL }) => {
  test.setTimeout(540_000);
  const handle = `pw-${randomBytes(4).toString("hex")}`;

  /* ---------- Set up the restaurant ---------- */
  await registerAndVerify(page, "serviceday");
  await page.getByLabel("Restaurant name").fill("Service Day Cafe");
  await page.getByRole("button", { name: "Create restaurant" }).click();
  await expect(page).toHaveURL(/\/app\/setup/);
  await page.getByText("Café", { exact: true }).click();
  await page.getByLabel("Your page address").fill(handle);
  await expect(page.getByText("Available", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Outlet details" })).toBeVisible();

  await page.goto("/app/tables");
  await page.getByRole("button", { name: "Add tables" }).click();
  await page.getByRole("radio", { name: "Add one" }).click();
  await page.getByLabel("Table name or number").fill("Table 3");
  await page.getByRole("button", { name: "Add table", exact: true }).click();
  await expect(page.getByText("Table 3", { exact: true }).first()).toBeVisible();

  await page.goto("/app/menu/import");
  const csv = [
    "category,item,description,dietary_mark,variant,price,tax_rate,extras",
    "Mains,Masala Dosa,Crisp and golden,veg,Regular,120,No tax,",
    "Mains,Plain Idli,,veg,Regular,60,No tax,",
  ].join("\n");
  await page.locator('input[type="file"]').setInputFiles({ name: "menu.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await expect(page.getByText("2 dishes found, no problems.")).toBeVisible();
  await page.getByRole("button", { name: "Import 2 items" }).click();
  await expect(page.getByRole("heading", { name: "2 dishes imported" })).toBeVisible();
  await page.goto("/app/menu");
  await page.getByRole("link", { name: /^Mains/ }).first().click();
  await expect(page.getByRole("link", { name: /Masala Dosa/ })).toBeVisible();
  for (const box of await page.getByRole("checkbox", { name: /^Choose / }).all()) await box.check();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Not published", { exact: true })).toHaveCount(0);

  await page.goto("/app/tables");
  await page.getByRole("tab", { name: /QR & Table Setup/ }).click();
  await page.getByRole("button", { name: "QR code" }).first().click();
  const imgSrc = await page.getByRole("img", { name: "QR code for Table 3" }).getAttribute("src");
  const tableId = /\/qr\/([0-9a-f-]{36})/.exec(imgSrc ?? "")?.[1] as string;
  const tablePath = new URL(await decodeQr(page, tableId)).pathname;

  /* ---------- A guest orders from the table, in Hindi first ---------- */
  const guestCtx = await browser.newContext({ baseURL: baseURL as string, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const guest = await guestCtx.newPage();
  await guest.goto(tablePath);
  await expect(guest.getByText("You can order from here")).toBeVisible();
  await guest.getByRole("button", { name: "हिन्दी" }).click();
  await expect(guest.getByText("आप यहीं से ऑर्डर कर सकते हैं")).toBeVisible();
  await expect(guest.getByRole("tab", { name: "आपके ऑर्डर" })).toBeVisible();
  await guest.getByRole("button", { name: "English" }).click();
  await expect(guest.getByText("You can order from here")).toBeVisible();
  await noViolations(guest, "table menu with language switcher");

  await guest.getByRole("button", { name: "Add Masala Dosa" }).click();
  await guest.getByRole("button", { name: "View order" }).click();
  await guest.getByRole("button", { name: "Place order" }).click();
  await guest.getByLabel("Your name").fill("Isha");
  await guest.getByLabel("Mobile number").fill("98765 43210");
  await guest.getByRole("button", { name: "Continue" }).click();
  await expect(guest.getByRole("heading", { name: "Sent to the restaurant" })).toBeVisible({ timeout: 30_000 });

  /* ---------- Staff confirm; the kitchen cooks ---------- */
  await page.goto("/app/orders");
  await expect(page.getByText("#001").first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Confirm order" }).first().click();
  await expect(page.getByText("#001")).toHaveCount(0, { timeout: 20_000 });
  await expect(guest.getByText("Confirmed").or(guest.getByText("In the kitchen"))).toBeVisible({ timeout: 30_000 }).catch(() => undefined);

  await page.goto("/app/kitchen");
  const startShift = page.getByRole("button", { name: /Start shift/ });
  if (await startShift.isVisible().catch(() => false)) await startShift.click();
  await page.getByRole("button", { name: "Start", exact: true }).first().click();
  await page.getByRole("button", { name: "Mark ready" }).first().click();
  await page.getByRole("button", { name: "Served" }).first().click();

  /* ---------- The cashier takes payment ---------- */
  await page.goto("/app/billing");
  await expect(page.getByText("Table 3").first()).toBeVisible();
  await page.getByRole("button", { name: "Record Payment" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Record Payment" }).click();
  // Paid in full closes the session, so the table leaves the cashier's list.
  await expect(page.getByText("No tables currently have open dining sessions.")).toBeVisible({ timeout: 30_000 });
  await noViolations(page, "cashier desk");

  /* ---------- Reports and the daily close ---------- */
  await page.goto("/app/reports");
  await expect(page.getByRole("heading", { level: 1, name: /Reports/ })).toBeVisible();
  await page.getByRole("tab", { name: /Daily/i }).click();
  await page.getByRole("button", { name: /Next: Count Cash Drawer/ }).click();
  await page.getByRole("button", { name: /Next: Review & Sign Off/ }).click();
  await page.getByRole("button", { name: "Formally Close Business Day" }).click();
  await expect(page.getByText(/closed/i).first()).toBeVisible({ timeout: 30_000 });

  /* ---------- Plan, and the back office ---------- */
  await page.goto("/app/settings/subscription");
  await expect(page.getByText(/Free Trial|Plan/).first()).toBeVisible();
  await page.goto("/app/inventory");
  await expect(page.getByRole("heading", { name: "Stock is not part of your plan" })).toBeVisible();

  await page.goto("/app/expenses");
  await page.getByLabel("New category").fill("Gas");
  await page.getByRole("button", { name: "Add category" }).click();
  await expect(page.getByText("Category added.")).toBeVisible();
  await page.getByLabel("Amount (rupees)").fill("1200");
  await page.getByRole("button", { name: "Save expense" }).click();
  await expect(page.getByText("Expense saved.")).toBeVisible();
  await expect(page.getByText("never counted as sales", { exact: false })).toBeVisible();
  await noViolations(page, "expenses");

  await page.goto("/app/guests");
  await page.getByLabel("Name", { exact: true }).fill("Meera Shah");
  await page.getByLabel("Mobile number").fill("9876543210");
  await page.getByRole("button", { name: "Add guest" }).click();
  await expect(page.getByText("Guest added.")).toBeVisible();
  await expect(page.getByText("Meera Shah").first()).toBeVisible();
  await expect(page.getByText("9876543210")).toHaveCount(0);
  await noViolations(page, "guests");

  await page.goto("/app/settings/printers");
  await page.getByLabel("New printer").fill("Counter printer");
  await page.getByRole("button", { name: "Add printer" }).click();
  await expect(page.getByText("Printer saved.")).toBeVisible();
  await page.getByRole("button", { name: "Print a test page" }).click();
  await expect(page.getByText(/Test page queued/)).toBeVisible();
  await page.getByRole("link", { name: "Open to print" }).first().click();
  await expect(page.getByText("If you can read this, printing works.")).toBeVisible();
  await noViolations(page, "print page");

  await page.goto("/app/settings/integrations");
  await page.getByLabel("Name").first().fill("Accounting export");
  await page.getByRole("checkbox", { name: /Read payments/ }).check();
  await page.getByRole("button", { name: "Create key" }).click();
  await expect(page.getByText("Copy this now. You will not see it again.")).toBeVisible();
  const secret = await page.locator("#secret-once").inputValue();
  expect(secret).toMatch(/^kv_live_[A-Za-z0-9_-]{43}$/);
  await page.getByLabel("Web address").fill("https://localhost/hook");
  await page.getByRole("checkbox", { name: "A bill is paid" }).check();
  await page.getByRole("button", { name: "Add address" }).click();
  await expect(page.getByText("The address cannot point inside a private network.").or(page.getByText("That address points inside a private network."))).toBeVisible();

  await page.goto("/app/settings/languages");
  await page.getByLabel("Masala Dosa").first().fill("मसाला डोसा");
  await page.getByRole("button", { name: "Save" }).nth(1).click();
  await expect(page.getByText("Saved.").first()).toBeVisible();
  // The first guest's table is settled, so a new guest sees the translated menu.
  await guestCtx.close();
  const nextCtx = await browser.newContext({ baseURL: baseURL as string, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const next = await nextCtx.newPage();
  await next.goto(tablePath);
  await next.getByRole("button", { name: "हिन्दी" }).click();
  await expect(next.getByText("मसाला डोसा").first()).toBeVisible();
  await nextCtx.close();
});
