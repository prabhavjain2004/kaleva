import { chromium } from "@playwright/test";

// Usage: tsx scripts/dev/shot.ts <path> <outfile> [width] [scheme] [fullPage] [baseUrl]
const [
  path = "",
  out = "shot.png",
  width = "375",
  scheme = "light",
  full = "1",
  base = "http://localhost:3100",
] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: Number(width), height: 800 },
  colorScheme: scheme as "light" | "dark",
});
await page.goto(`${base}/${path.replace(/^\/+/, "")}`, { waitUntil: "networkidle" });
await page.screenshot({ path: out, fullPage: full === "1" });
await browser.close();
