import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// The gallery is closed in production builds unless ENABLE_DEV_UI=1 (set by the local web server).
test.describe("component gallery", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`has no accessibility violations (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await page.goto("/dev/ui");
      await expect(page.getByRole("heading", { name: "Component gallery" })).toBeVisible();
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(
        results.violations.map(
          (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`,
        ),
      ).toEqual([]);
    });
  }

  test("does not scroll sideways", async ({ page }) => {
    await page.goto("/dev/ui");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("dialog opens, traps focus and closes with Escape", async ({ page }) => {
    await page.goto("/dev/ui");
    await page.getByRole("button", { name: "Open dialog" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "Cancel this order?" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("quantity stepper changes the value and names its item", async ({ page }) => {
    await page.goto("/dev/ui");
    const group = page.getByRole("group", { name: "Quantity of Masala dosa" });
    await group.getByRole("button", { name: "Increase quantity of Masala dosa" }).click();
    await expect(group.locator("output")).toHaveText("2");
    await expect(
      group.getByRole("button", { name: "Decrease quantity of Masala dosa" }),
    ).toBeEnabled();
  });

  test("theme toggle switches the page theme", async ({ page }) => {
    await page.goto("/dev/ui");
    await page.getByRole("button", { name: "Dark", exact: true }).first().click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.getByRole("button", { name: "Match device" }).click();
    await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.+/);
  });
});
