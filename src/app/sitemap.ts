import type { MetadataRoute } from "next";
import { serverEnv } from "@/lib/env";
import { listPublishedHandles } from "@/modules/publicpage";

/** The pages search engines may list: the landing page and every restaurant page that is turned on (Tech_4.1.4, Tech_4.3.5). */
// Built on request, not at build time, because it reads the list of published pages from the database.
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = serverEnv().APP_URL.replace(/\/$/, "");
  // A sitemap that cannot read the database still lists the landing page, and never fails the crawl.
  const pages = await listPublishedHandles().catch(() => []);
  return [
    { url: `${base}/`, changeFrequency: "monthly", priority: 1 },
    ...["pricing", "refunds", "shipping", "contact", "terms", "privacy"].map((path) => ({
      url: `${base}/${path}`,
      changeFrequency: "yearly" as const,
      priority: 0.5,
    })),
    ...pages.map((p) => ({ url: `${base}/${p.handle}`, lastModified: p.updatedAt, changeFrequency: "weekly" as const, priority: 0.7 })),
  ];
}
