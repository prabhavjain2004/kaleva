import { expect, test } from "@playwright/test";
import { createRestaurant, registerAndVerify } from "./helpers";

/** One person in two restaurants chooses between them, and the choice is checked on every request (PRD_1.2.2). */
test("a person in two restaurants can choose and switch between them", async ({ page }) => {
  await registerAndVerify(page, "twoplaces");
  await createRestaurant(page, "First Place");
  await expect(page.getByRole("heading", { name: "First Place" })).toBeVisible();

  // A second restaurant for the same person.
  await page.goto("/app/new");
  await page.getByLabel("Restaurant name").fill("Second Place");
  await page.getByRole("button", { name: "Create restaurant" }).click();
  await expect(page).toHaveURL(/\/app\/setup/);
  await page.goto("/app/dashboard");
  await expect(page.getByRole("heading", { name: "Second Place" })).toBeVisible();

  // The person's menu offers to switch, and the chooser lists both with their role.
  await page.getByRole("button", { name: /@example\.test/ }).first().click();
  await page.getByRole("menuitem", { name: "Switch restaurant" }).click();
  await expect(page).toHaveURL(/\/choose-restaurant/);
  await expect(page.getByRole("button", { name: /First Place/ })).toContainText("Owner");
  await expect(page.getByRole("button", { name: /Second Place/ })).toBeVisible();
  await page.getByRole("button", { name: /First Place/ }).click();
  await expect(page).toHaveURL(/\/app\/dashboard/);
  await expect(page.getByRole("heading", { name: "First Place" })).toBeVisible();
  // Each restaurant has its own team and access levels.
  await page.goto("/app/team");
  await expect(page.getByText("Second Place")).toHaveCount(0);
});
