import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests (Tech_0.4.2). Against a deployment when E2E_BASE_URL is set (the dev
 * deployment smoke test in CI); otherwise against a production build started locally.
 * Run `pnpm build` first when using the local server.
 */
const external = process.env.E2E_BASE_URL;
const port = Number(process.env.E2E_PORT ?? 3100);

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 120_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: external ?? `http://localhost:${port}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    // Phone runs the responsive and design-system checks. Desktop runs the full journeys.
    { name: "phone", testMatch: /(phone-|design-system|smoke).*.spec.ts/, use: { ...devices["Pixel 7"] } },
    {
      name: "desktop",
      testIgnore: /phone-.*.spec.ts/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
    },
  ],
  webServer: external
    ? undefined
    : {
        command: `node node_modules/next/dist/bin/next start -p ${port}`,
        url: `http://localhost:${port}/api/health`,
        reuseExistingServer: false,
        stdout: "pipe",
        stderr: "pipe",
        timeout: 120_000,
        env: { ENABLE_DEV_UI: "1" },
      },
});
