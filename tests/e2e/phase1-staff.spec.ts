import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { PASSWORD, createRestaurant, emailFor, linkIn, registerAndVerify, signIn, uniqueEmail } from "./helpers";

/**
 * Phase 1 journey: a person registers, confirms their email, creates a restaurant, builds an access level,
 * invites a team member who joins, and an Admin deactivates them. Runs against the real server.
 */
test.describe.configure({ mode: "serial" });

const ownerLabel = "owner";
let ownerEmail = "";
const waiterEmail = uniqueEmail("waiter");

test("a visitor is sent to sign in, and the staff area is closed to them", async ({ page }) => {
  await page.goto("/app/team");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fapp%2Fteam/);
  await expect(page.getByRole("heading", { name: "Sign in to Kaleva" })).toBeVisible();
});

test("security headers are present and the camera is blocked", async ({ request }) => {
  const res = await request.get("/sign-in");
  const h = res.headers();
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(h["content-security-policy"]).toMatch(/nonce-/);
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(h["permissions-policy"]).toContain("camera=()");
  const home = await request.get("/");
  expect(home.headers()["content-security-policy"]).not.toMatch(/nonce-/);
});

test("registering sends a link, and an unconfirmed account cannot sign in", async ({ page }) => {
  ownerEmail = uniqueEmail(ownerLabel);
  await page.goto("/");
  await page.getByRole("link", { name: "Create your restaurant" }).first().click();
  await page.getByLabel("Your name").fill("Asha Rao");
  await page.getByLabel("Email").fill(ownerEmail);
  await page.getByLabel("Password", { exact: true }).fill("short");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Use at least 10 characters.").first()).toBeVisible();
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/check-email/);
  await expect(page.getByText(ownerEmail)).toBeVisible();
  await expect(page.getByRole("button", { name: /Resend email in \d+s/ })).toBeDisabled();

  // Not confirmed yet: signing in goes back to the check-your-email screen.
  await signIn(page, ownerEmail, PASSWORD, { wait: false });
  await expect(page).toHaveURL(/\/check-email/);
  await expect(page.locator("body")).not.toContainText("Restaurant");
});

test("confirming the email signs the owner in and they create a restaurant", async ({ page }) => {
  const mail = await emailFor(ownerEmail, "verify-email");
  await page.goto(linkIn(mail));
  await createRestaurant(page, "Hotel Deepali");
  const nav = page.getByRole("navigation", { name: "Main" }).first();
  await expect(nav.getByRole("link", { name: "Team" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Access levels" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Activity" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Hotel Deepali" })).toBeVisible();
});

test("the owner sees the starter access levels and can build one with a live summary", async ({ page }) => {
  await signIn(page, ownerEmail);
  await page.goto("/app/access");
  for (const name of ["Branch Manager", "Cashier", "Waiter", "Kitchen / Station"]) {
    await expect(page.getByRole("link", { name })).toBeVisible();
  }
  await page.getByRole("link", { name: "New access level" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Floor lead");
  await page.getByLabel("Confirm orders").check();
  const summary = page.getByRole("complementary", { name: "What this person can do" });
  await expect(summary).toContainText("Confirm or decline new orders");
  await expect(summary).toContainText("See orders");
  await page.getByLabel("Give discounts").check();
  await page.getByLabel("Give discounts up to").fill("12");
  await expect(summary).toContainText("Give discounts up to 12%");
  await page.getByRole("button", { name: "Create access level" }).click();
  await expect(page).toHaveURL(/\/app\/access$/);
  await expect(page.getByRole("link", { name: "Floor lead" })).toBeVisible();
});

test("an access level that nobody uses can be deleted", async ({ page }) => {
  await signIn(page, ownerEmail);
  await page.goto("/app/access");
  await page.getByRole("link", { name: "Floor lead" }).click();
  await page.getByRole("button", { name: "Delete access level" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete access level" }).click();
  await expect(page).toHaveURL(/\/app\/access$/);
  await expect(page.getByRole("link", { name: "Floor lead" })).toHaveCount(0);
});

test("inviting a team member sends a link that works once", async ({ page, browser }) => {
  await signIn(page, ownerEmail);
  await page.goto("/app/team");
  await page.getByRole("button", { name: "Invite team member" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Email").fill(waiterEmail);
  await dialog.getByRole("combobox", { name: "Access level" }).click();
  await page.getByRole("option", { name: "Waiter" }).click();
  await dialog.getByRole("button", { name: "Send invitation" }).click();
  await expect(dialog).toContainText(`Invitation sent to ${waiterEmail}. It expires in 3 days.`);
  await expect(page.getByText("Waiting to accept")).toBeVisible();

  // A new person opens the link in their own browser.
  const mail = await emailFor(waiterEmail, "invitation");
  const link = linkIn(mail);
  const guest = await browser.newContext();
  const waiter = await guest.newPage();
  await waiter.goto(link);
  await expect(waiter.getByRole("heading", { name: "Join Hotel Deepali" })).toBeVisible();
  await expect(waiter.getByText("Confirm or decline new orders")).toBeVisible();
  await waiter.getByLabel("Your name").fill("Ravi Kumar");
  await waiter.getByLabel("Choose a password").fill(PASSWORD);
  await waiter.getByRole("button", { name: "Accept and create account" }).click();
  // A waiter lands on the first page their level allows, the order inbox, and it opens without a Settings right.
  await expect(waiter).toHaveURL(/\/app\/orders/);
  await expect(waiter.locator("main h1").first()).toBeVisible();

  // They see only what their level allows, and a clear message elsewhere.
  const nav = waiter.getByRole("navigation", { name: "Main" }).first();
  await expect(nav.getByRole("link", { name: "Access levels" })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Team" })).toHaveCount(0);
  await waiter.goto("/app/team");
  await expect(waiter.getByRole("heading", { name: "You do not have access to Team" })).toBeVisible();
  await expect(waiter.getByText("Ask an Admin to update your access level.")).toBeVisible();
  await waiter.goto("/app/access");
  await expect(waiter.getByRole("heading", { name: "You do not have access to Access levels" })).toBeVisible();

  // The link cannot be used a second time.
  const again = await browser.newContext();
  const second = await again.newPage();
  await second.goto(link);
  await expect(second.getByRole("heading", { name: "This invitation has expired" })).toBeVisible();

  // The owner deactivates them: their next request is refused.
  await page.goto("/app/team");
  await page.getByRole("button", { name: "Actions for Ravi Kumar" }).click();
  await page.getByRole("menuitem", { name: "Deactivate" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Deactivate" }).click();
  await expect(page.getByText("Deactivated")).toBeVisible();
  await waiter.goto("/app/dashboard");
  await expect(waiter).toHaveURL(/\/sign-in/);
  await guest.close();
  await again.close();
});

test("the activity page lists the changes with who and when", async ({ page }) => {
  await signIn(page, ownerEmail);
  await page.goto("/app/activity");
  const changes = page.getByRole("list", { name: "Changes" });
  await expect(changes.getByText("Restaurant was created")).toBeVisible();
  await expect(changes.getByText("Invitation was sent")).toBeVisible();
  await expect(changes.getByText("Team member was deactivated")).toBeVisible();
  await page.getByLabel("Type of change").selectOption("invitation.accepted");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(changes.getByText("Invitation was accepted")).toBeVisible();
  await expect(changes.getByText("Restaurant was created")).toHaveCount(0);
});

test("forgot password sends a link that sets a new password once", async ({ page }) => {
  await page.goto("/forgot-password");
  await page.getByLabel("Email").fill(ownerEmail);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText("If that email has an account, a reset link is on its way.")).toBeVisible();
  const mail = await emailFor(ownerEmail, "reset-password");
  const link = linkIn(mail);
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
  await page.getByLabel("New password").fill("a brand new password 42");
  await page.getByRole("button", { name: "Set new password" }).click();
  await expect(page).toHaveURL(/\/sign-in\?reset=1/);
  await signIn(page, ownerEmail, "a brand new password 42");
  await expect(page).toHaveURL(/\/app\/dashboard/);
  // The old link no longer works.
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "This link has expired" })).toBeVisible();
});

test("a wrong password gives one clear message", async ({ page }) => {
  await signIn(page, ownerEmail, "definitely the wrong password", { wait: false });
  await expect(
    page.getByRole("alert").filter({ hasText: "The email or password is not right" }),
  ).toContainText("The email or password is not right. Try again or reset your password.");
});

test("sign-in, sign-up, team and access screens have no accessibility violations", async ({ page }) => {
  for (const path of ["/sign-in", "/sign-up", "/forgot-password"]) {
    await page.goto(path);
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(r.violations.map((v) => `${path} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
  }
  await signIn(page, ownerEmail, "a brand new password 42");
  for (const path of ["/app/dashboard", "/app/team", "/app/access", "/app/access/new", "/app/activity"]) {
    await page.goto(path);
    await expect(page.locator("main h1").first()).toBeVisible();
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(r.violations.map((v) => `${path} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
  }
});

test("registering again with a known address gives the same answer", async ({ page }) => {
  await registerAndVerifyLikeAgain(page, ownerEmail);
});

async function registerAndVerifyLikeAgain(page: import("@playwright/test").Page, email: string) {
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill("Someone Else");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/check-email/);
  await expect(page.getByText(email)).toBeVisible();
}

void registerAndVerify;
