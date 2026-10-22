import type { MetadataRoute } from "next";
import { serverEnv } from "@/lib/env";

/** Search engines may read the landing page and restaurant pages. The staff app, the console, table links and receipts are off limits. */
export default function robots(): MetadataRoute.Robots {
  const base = serverEnv().APP_URL.replace(/\/$/, "");
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/app", "/platform", "/t/", "/r/", "/api/", "/scan"] }],
    sitemap: `${base}/sitemap.xml`,
  };
}
