import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { getPublicPage } from "@/lib/public-data";
import { themeFor } from "@/lib/public-theme";
import { publicPageUrl } from "@/lib/public-url";
import { JsonLd } from "./json-ld";
import { RestaurantPage } from "./restaurant-page";

/**
 * Shared by `/<handle>` and `/<handle>/<outlet>` (Tech_4.1.2, Tech_4.3). Addresses are lower case: any other spelling is sent
 * to the canonical one with a permanent redirect, and so is a retired handle. A page that is off answers not-found.
 */
async function resolve(handle: string, outlet: string | null) {
  const lower = handle.toLowerCase();
  const lowerOutlet = outlet === null ? null : outlet.toLowerCase();
  if (lower !== handle || lowerOutlet !== outlet) {
    permanentRedirect(lowerOutlet ? `/${lower}/${lowerOutlet}` : `/${lower}`);
  }
  const result = await getPublicPage(lower, lowerOutlet);
  if (result.kind === "redirect")
    permanentRedirect(lowerOutlet ? `/${result.handle}/${lowerOutlet}` : `/${result.handle}`);
  if (result.kind === "not_found") notFound();
  return result.data;
}

export async function restaurantMetadata(handle: string, outlet: string | null): Promise<Metadata> {
  const lower = handle.toLowerCase();
  const result = await getPublicPage(lower, outlet === null ? null : outlet.toLowerCase());
  if (result.kind !== "ok")
    return { title: "Restaurant not found", robots: { index: false, follow: false } };
  const { brand, outlet: here } = result.data;
  const title = here && result.data.outlets.length > 1 ? `${brand.name}, ${here.name}` : brand.name;
  const description =
    brand.page.tagline || brand.page.about.slice(0, 160) || `The menu at ${brand.name}.`;
  const path = outlet ? `/${lower}/${outlet.toLowerCase()}` : `/${lower}`;
  const url = `${publicPageUrl(lower)}${outlet ? `/${outlet.toLowerCase()}` : ""}`;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      title,
      description,
      url,
      type: "website",
      siteName: brand.name,
      ...(brand.cover ? { images: [{ url: brand.cover.url }] } : {}),
    },
    other: { "kaleva:path": path },
  };
}

export async function RestaurantRoute({
  handle,
  outlet = null,
}: {
  handle: string;
  outlet?: string | null;
}) {
  const data = await resolve(handle, outlet);
  const { brand, outlets, outlet: here, menu } = data;
  const url = `${publicPageUrl(brand.handle)}${here?.handle && outlets.length > 1 ? `/${here.handle}` : ""}`;
  return (
    <div style={themeFor(brand.page)} className="bg-bg">
      <RestaurantPage brand={brand} outlets={outlets} outlet={here} menu={menu} />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "Restaurant",
          name: brand.name,
          url,
          ...(brand.page.cuisine.length > 0 ? { servesCuisine: brand.page.cuisine } : {}),
          ...(brand.logo ? { logo: brand.logo.url } : {}),
          ...(brand.cover ? { image: brand.cover.url } : {}),
          ...(here?.address
            ? {
                address: {
                  "@type": "PostalAddress",
                  streetAddress: here.address,
                  ...(here.city ? { addressLocality: here.city } : {}),
                },
              }
            : {}),
          ...(menu ? { hasMenu: { "@type": "Menu", name: `${brand.name} menu`, url } } : {}),
        }}
      />
    </div>
  );
}
