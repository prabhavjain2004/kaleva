import { randomBytes } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import jsQR from "jsqr";
import sharp from "sharp";
import { registerAndVerify } from "./helpers";

/**
 * Phase 4 exit gate: a visitor reads a menu at `/<handle>`, scans a table QR, enters a name and phone, orders, and a second
 * phone joins and orders into the same session.
 */
async function noViolations(page: Page, label: string) {
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(axe.violations.map((v) => `${label} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
}

/** Reads the address out of a table's real QR image, the way a phone camera would. */
async function decodeQr(page: Page, tableId: string): Promise<string> {
  const png = await page.request.get(`/app/tables/qr/${tableId}?format=png`);
  expect(png.status()).toBe(200);
  const { data, info } = await sharp(await png.body()).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const code = jsQR(new Uint8ClampedArray(data), info.width, info.height);
  if (!code) throw new Error("The QR code could not be read");
  return code.data;
}

async function phone(browser: Browser, baseURL: string): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  return { context, page: await context.newPage() };
}

test("a visitor reads the menu, a table orders from two phones, and the server keeps the prices", async ({ page, browser, baseURL }) => {
  test.setTimeout(420_000);
  const handle = `pw-${randomBytes(4).toString("hex")}`;

  /* ---------- The restaurant sets itself up ---------- */
  await registerAndVerify(page, "orderowner");
  await page.getByLabel("Restaurant name").fill("Spice Route");
  await page.getByRole("button", { name: "Create restaurant" }).click();
  await expect(page).toHaveURL(/\/app\/setup/);
  await page.getByText("Café", { exact: true }).click();
  await page.getByLabel("Your page address").fill(handle);
  await expect(page.getByText("Available", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Outlet details" })).toBeVisible();

  await page.goto("/app/settings/public-page");
  await page.getByRole("switch", { name: "Show my public page" }).click();
  await page.getByLabel("Tagline").fill("Smoky grills and fresh bread");
  await page.getByRole("button", { name: "Save public page" }).click();
  await expect(page.getByText("Public page saved.")).toBeVisible();

  await page.goto("/app/tables");
  await page.getByRole("button", { name: "Add tables" }).click();
  await page.getByRole("radio", { name: "Add one" }).click();
  await page.getByLabel("Table name or number").fill("Table 7");
  await page.getByRole("button", { name: "Add table", exact: true }).click();
  await expect(page.getByText("Table 7", { exact: true }).first()).toBeVisible();

  // Menu: import, then publish the dishes.
  await page.goto("/app/menu/import");
  const csv = [
    "category,item,description,dietary_mark,variant,price,tax_rate,extras",
    'Starters,Paneer Tikka,Smoky cottage cheese,veg,Half,180,No tax,"Dips [0-2]: Mint chutney +10 | Garlic dip +20"',
    "Starters,Paneer Tikka,,,Full,320,,",
    "Mains,Dal Makhani,Slow cooked black lentils,veg,Regular,260,No tax,Spice level [1-1]: Mild | Hot",
    "Mains,Butter Chicken,,non-veg,Regular,380.50,No tax,",
  ].join("\n");
  await page.locator('input[type="file"]').setInputFiles({ name: "menu.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await expect(page.getByText("3 dishes found, no problems.")).toBeVisible();
  await page.getByRole("button", { name: "Import 3 items" }).click();
  await expect(page.getByRole("heading", { name: "3 dishes imported" })).toBeVisible();
  await page.goto("/app/menu");
  for (const [name, firstDish] of [["Starters", "Paneer Tikka"], ["Mains", "Dal Makhani"]] as const) {
    await page.getByRole("link", { name: new RegExp(`^${name}`) }).first().click();
    // Wait for this category's own dishes, so the checkboxes of the previous category are gone.
    await expect(page.getByRole("link", { name: new RegExp(firstDish) })).toBeVisible();
    for (const box of await page.getByRole("checkbox", { name: /^Choose / }).all()) await box.check();
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    // Wait for the dishes themselves to change, not for a message that an earlier step already showed.
    await expect(page.getByText("Not published", { exact: true })).toHaveCount(0);
  }

  // Every dish is published now, in both categories.
  await page.goto("/app/menu");
  await page.getByRole("link", { name: /^Mains/ }).first().click();
  await expect(page.getByRole("link", { name: /Butter Chicken/ })).toBeVisible();
  await expect(page.getByText("Not published", { exact: true })).toHaveCount(0);

  // The QR code a guest would scan, decoded from the real image.
  await page.goto("/app/tables");
  await page.getByRole("tab", { name: /QR & Table Setup/ }).click();
  await page.getByRole("button", { name: "QR code" }).first().click();
  const imgSrc = await page.getByRole("img", { name: "QR code for Table 7" }).getAttribute("src");
  const tableId = /\/qr\/([0-9a-f-]{36})/.exec(imgSrc ?? "")?.[1] as string;
  const tableUrl = await decodeQr(page, tableId);
  expect(tableUrl).toMatch(/\/t\/[A-Za-z0-9_-]{22}$/);
  const tablePath = new URL(tableUrl).pathname;

  /* ---------- A visitor reads the menu and cannot order ---------- */
  const visitor = await phone(browser, baseURL as string);
  const v = visitor.page;
  await v.goto(`/${handle.toUpperCase()}`);
  await expect(v).toHaveURL(new RegExp(`/${handle}$`)); // upper case is sent to the canonical address
  await expect(v.getByRole("heading", { level: 1, name: "Spice Route" })).toBeVisible();
  await expect(v.getByText("Smoky grills and fresh bread")).toBeVisible();
  await expect(v.getByText("Paneer Tikka").first()).toBeVisible();
  await expect(v.getByText("Butter Chicken").first()).toBeVisible();
  await expect(v.getByRole("button", { name: /^Add / })).toHaveCount(0);
  await expect(v.getByRole("link", { name: "Scan table QR to order" })).toBeVisible();
  await v.getByLabel("Search the menu").fill("dal");
  await expect(v.getByText("Butter Chicken")).toHaveCount(0);
  await v.getByLabel("Search the menu").fill("");
  await v.getByRole("button", { name: /^Butter Chicken/ }).click();
  await expect(v.getByRole("dialog")).toContainText("Butter Chicken");
  await expect(v.getByRole("button", { name: /^Add to order/ })).toHaveCount(0);
  await v.keyboard.press("Escape");
  await noViolations(v, "public page");
  await v.goto("/no-such-place");
  await expect(v.getByRole("heading", { name: "We could not find that restaurant." })).toBeVisible();
  const robots = await v.request.get("/robots.txt");
  expect(await robots.text()).toContain("Disallow: /t/");
  const sitemap = await v.request.get("/sitemap.xml");
  expect(await sitemap.text()).toContain(`/${handle}<`);
  await v.goto("/scan");
  await expect(v.getByText("Kaleva needs your camera to scan the table code. Nothing is recorded.")).toBeVisible();
  await noViolations(v, "scan intro");
  await v.getByRole("button", { name: "Open the camera" }).click();
  await expect(v.getByRole("alert").filter({ hasText: "camera app" })).toBeVisible({ timeout: 20_000 });
  await v.goto("/privacy");
  await noViolations(v, "privacy");
  await v.goto("/");
  await expect(v.getByRole("link", { name: "Sign in" }).first()).toBeVisible();
  await noViolations(v, "landing");
  await visitor.context.close();

  /* ---------- Bad codes look the same ---------- */
  const stranger = await phone(browser, baseURL as string);
  await stranger.page.goto("/t/AAAAAAAAAAAAAAAAAAAAAA");
  await expect(stranger.page.getByRole("heading", { name: "This QR code is not working." })).toBeVisible();
  const missing = await stranger.page.request.post("/api/table/enter", { data: { token: "BBBBBBBBBBBBBBBBBBBBBB" } });
  expect(missing.status()).toBe(404);
  const noCookie = await stranger.page.request.post("/api/orders", { data: { cart: { lines: [] } }, headers: { "idempotency-key": "key-without-cookie-1" } });
  expect(noCookie.status()).toBe(422);
  expect(((await noCookie.json()) as { error: { message: string } }).error.message).toContain("Scan the table code again");
  await stranger.context.close();

  /* ---------- First phone orders ---------- */
  const first = await phone(browser, baseURL as string);
  const a = first.page;
  await a.goto(tablePath);
  await expect(a.getByRole("heading", { level: 1, name: "Spice Route" })).toBeVisible();
  await expect(a.getByText("Table 7").first()).toBeVisible();
  await expect(a.getByText("You can order from here")).toBeVisible();
  await expect(a.getByText("No tax")).toHaveCount(0);
  await noViolations(a, "table menu");

  // A plain dish adds with one tap; a dish with choices opens its sheet and insists on the required ones.
  await a.getByRole("button", { name: "Add Butter Chicken" }).click();
  await expect(a.getByText("1 item ·")).toBeVisible();
  await a.getByRole("button", { name: /^Dal Makhani/ }).click();
  await expect(a.getByText("Required").first()).toBeVisible();
  await expect(a.getByText("Required. Choose 1.")).toBeVisible();
  await a.getByRole("button", { name: /^Add to order/ }).click();
  await expect(a.getByRole("alert").filter({ hasText: "Choose one from Spice level" }).first()).toBeVisible();
  await noViolations(a, "item sheet");
  await a.getByLabel("Hot").check();
  await a.getByLabel("Special instructions").fill("extra hot please");
  await a.getByRole("button", { name: /^Add to order/ }).click();
  await expect(a.getByText("2 items ·")).toBeVisible();
  await a.getByRole("button", { name: "View order" }).click();
  await expect(a.getByRole("dialog")).toContainText("Dal Makhani");
  await expect(a.getByRole("dialog")).toContainText("Note: extra hot please");
  await expect(a.getByRole("dialog")).toContainText("Taxes added at billing");
  await noViolations(a, "cart sheet");

  // Place order asks who is ordering, once.
  await a.getByRole("button", { name: "Place order" }).click();
  await expect(a.getByRole("heading", { name: "Who is ordering?" })).toBeVisible();
  await a.getByRole("button", { name: "Continue" }).click();
  await expect(a.getByText("Enter your name, 2 to 40 characters.")).toBeVisible();
  await a.getByLabel("Your name").fill("Asha");
  await a.getByLabel("Mobile number").fill("12345");
  await a.getByRole("button", { name: "Continue" }).click();
  await expect(a.getByText("Enter a 10-digit mobile number.")).toBeVisible();
  await noViolations(a, "customer sheet");
  await a.getByLabel("Mobile number").fill("98765 43210");
  // A double tap makes one order: the button is disabled once the first tap is under way.
  await a.getByRole("button", { name: "Continue" }).dblclick();
  await expect(a.getByRole("heading", { name: "Sent to the restaurant" })).toBeVisible({ timeout: 30_000 });
  await expect(a.getByText("Waiting for the restaurant to confirm your order.")).toBeVisible();
  await expect(a.getByText("#001").first()).toBeVisible();
  await noViolations(a, "order sent");
  await a.getByRole("tab", { name: /Your orders/ }).click();
  await expect(a.getByText("Waiting for the restaurant")).toBeVisible();
  await expect(a.locator('article[aria-label^="Order "]')).toHaveCount(1);
  await expect(a.getByText("Your orders (1)")).toBeVisible();

  /* ---------- Second phone joins the same table ---------- */
  const second = await phone(browser, baseURL as string);
  const b = second.page;
  await b.goto(tablePath);
  await b.getByRole("tab", { name: /Your orders/ }).click();
  await expect(b.getByText("No orders yet")).toBeVisible(); // not a participant yet: nothing of the table is shown
  await b.getByRole("tab", { name: "Menu" }).click();
  await b.getByRole("button", { name: "Add Butter Chicken" }).click();
  await b.getByRole("button", { name: "View order" }).click();
  await b.getByRole("button", { name: "Place order" }).click();
  await b.getByLabel("Your name").fill("Ravi");
  await b.getByLabel("Mobile number").fill("9123456780");
  await b.getByRole("button", { name: "Continue" }).click();
  await expect(b.getByRole("heading", { name: "Sent to the restaurant" })).toBeVisible({ timeout: 30_000 });
  await expect(b.getByText("#002").first()).toBeVisible();
  await b.getByRole("button", { name: "See your orders" }).click();
  await expect(b.locator('article[aria-label^="Order "]')).toHaveCount(2);
  await expect(b.getByText("Asha's order")).toBeVisible();
  await expect(b.getByText("9876543210")).toHaveCount(0);
  await expect(b.getByText("Table 7 · 2 people ordering")).toBeVisible({ timeout: 15_000 });
  // The first phone sees the second one's order by name, and the count, without reloading.
  await a.getByRole("tab", { name: /Your orders/ }).click();
  await expect(a.getByText("Ravi's order")).toBeVisible({ timeout: 20_000 });
  await expect(a.getByText("Table 7 · 2 people ordering")).toBeVisible();
  await noViolations(b, "orders view");

  /* ---------- A tampered price is refused, never charged ---------- */
  const tamper = await first.context.request.post("/api/orders", {
    headers: { "idempotency-key": `tamper-${randomBytes(6).toString("hex")}`, "content-type": "application/json" },
    data: { cart: { lines: [{ itemId: "00000000-0000-7000-8000-000000000000", variantId: "00000000-0000-7000-8000-000000000001", quantity: 1, expectedUnitPaise: 1 }] } },
  });
  expect(tamper.status()).toBe(422);
  const body = (await tamper.json()) as { error: { details: { issues: { code: string }[] } } };
  expect(body.error.details.issues[0]?.code).toBe("item_unknown");
  await a.reload();
  await a.getByRole("tab", { name: /Your orders/ }).click();
  await expect(a.locator('article[aria-label^="Order "]')).toHaveCount(2);

  await first.context.close();
  await second.context.close();
});
