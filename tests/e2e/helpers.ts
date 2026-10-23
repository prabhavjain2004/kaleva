import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";

export const PASSWORD = "correct horse battery staple";

export function uniqueEmail(label: string): string {
  return `${label}-${randomBytes(4).toString("hex")}@example.test`;
}

type StoredEmail = { to: string; tag: string; subject: string; text: string; at: string };

function mailDir(): string {
  const dir = process.env.E2E_EMAIL_DIR;
  if (!dir) throw new Error("E2E_EMAIL_DIR is not set. Run the journeys with `pnpm e2e`.");
  return dir;
}

/** The newest email of a kind for an address, read from the local email stand-in. */
export async function emailFor(to: string, tag: string, timeoutMs = 15_000): Promise<StoredEmail> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    let files: string[] = [];
    try {
      files = readdirSync(mailDir()).sort().reverse();
    } catch {
      files = [];
    }
    for (const f of files) {
      const mail = JSON.parse(readFileSync(join(mailDir(), f), "utf8")) as StoredEmail;
      if (mail.to === to && mail.tag === tag) return mail;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`No ${tag} email for ${to}`);
}

export function linkIn(mail: StoredEmail): string {
  const url = /https?:\/\/\S+/.exec(mail.text)?.[0];
  if (!url) throw new Error("No link in the email");
  return url;
}

/** Registers, confirms the email and lands on the "create your restaurant" screen. */
export async function registerAndVerify(page: Page, label: string, name = "Asha Rao"): Promise<string> {
  const email = uniqueEmail(label);
  // Sign-up is limited to ten an hour per address. Each journey comes from its own made-up address, as real people would.
  const [b1 = 1, b2 = 1, b3 = 1] = randomBytes(3);
  const fakeIp = `10.${b1}.${b2}.${1 + (b3 % 250)}`;
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": fakeIp });
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/check-email/);
  await page.context().setExtraHTTPHeaders({});
  const mail = await emailFor(email, "verify-email");
  await page.goto(linkIn(mail));
  return email;
}

/** Signs in. By default waits until the staff app has loaded; pass `wait: false` when sign-in should fail. */
export async function signIn(page: Page, email: string, password = PASSWORD, options: { wait?: boolean } = {}): Promise<void> {
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  if (options.wait !== false) await page.waitForURL(/\/app(\/|$)/);
}

export async function createRestaurant(page: Page, name: string): Promise<void> {
  await expect(page).toHaveURL(/\/app\/new/);
  await page.getByLabel("Restaurant name").fill(name);
  await page.getByRole("button", { name: "Create restaurant" }).click();
  // A new restaurant starts in the setup wizard. Most journeys want the overview.
  await expect(page).toHaveURL(/\/app\/setup/);
  await page.goto("/app/dashboard");
  await expect(page).toHaveURL(/\/app\/dashboard/);
}
