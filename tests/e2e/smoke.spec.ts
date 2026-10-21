import { expect, test } from "@playwright/test";

test.describe("smoke", () => {
  test("the app answers its health checks", async ({ request }) => {
    const live = await request.get("/api/health");
    expect(live.ok()).toBe(true);
    expect((await live.json()).status).toBe("ok");

    const db = await request.get("/api/health/db");
    expect(db.ok()).toBe(true);
    expect((await db.json()).status).toBe("ok");
  });

  test("the home page loads", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("body")).toContainText("Kaleva");
  });

  test("unknown paths show a not-found page", async ({ page }) => {
    const res = await page.goto("/definitely-not-a-real-page-xyz");
    expect(res?.status()).toBe(404);
  });
});
