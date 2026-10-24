import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { MapPin, QrCode } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { PublicBrand, PublicMenu, PublicOutlet } from "@/modules/publicsite/client";
import { PublicMenuView } from "./public-menu-view";

/**
 * A restaurant's public page (UX_4.3.1, UX_4.3.2): cover, name, cuisine and whether it is open now, the menu and a sticky "Scan
 * table QR to order" bar. Server rendered, with the restaurant's own theme applied on the wrapper. With several outlets the brand
 * page lists them and each outlet page holds its own menu, hours and address.
 */
export function RestaurantPage({
  brand,
  outlets,
  outlet,
  menu,
}: {
  brand: PublicBrand;
  outlets: PublicOutlet[];
  outlet: PublicOutlet | null;
  menu: PublicMenu | null;
}) {
  const { page } = brand;
  const multi = outlets.length > 1;
  const hereHandle = outlet?.handle ?? null;
  return (
    <div
      className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col bg-bg"
      style={{ fontFamily: "var(--font-restaurant-body)" }}
    >
      <header className="relative flex flex-col">
        <div className="relative h-44 w-full bg-restaurant-accent sm:h-56 lg:h-72">
          {brand.cover ? (
            <Image
              src={brand.cover.url}
              alt=""
              fill
              sizes="(min-width: 1024px) 64rem, 100vw"
              className="object-cover"
              priority
            />
          ) : null}
        </div>
        <div className="flex gap-4 px-4 pb-4">
          <div className="relative z-10 -mt-10 flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-(--card-radius) border-4 border-bg bg-surface">
            {brand.logo ? (
              <Image
                src={brand.logo.url}
                alt={`${brand.name} logo`}
                width={80}
                height={80}
                className="size-full object-cover"
              />
            ) : (
              <span className="text-3xl font-semibold text-restaurant-accent" aria-hidden="true">
                {brand.name.slice(0, 1).toUpperCase()}
              </span>
            )}
          </div>
          <div className="flex min-w-0 flex-col gap-1 pt-2">
            <h1
              className="text-3xl font-semibold"
              style={{ fontFamily: "var(--font-restaurant-heading)" }}
            >
              {brand.name}
            </h1>
            {page.tagline ? <p className="text-lg text-text-muted">{page.tagline}</p> : null}
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-base text-text-muted">
              {page.cuisine.length > 0 ? <span>{page.cuisine.join(", ")}</span> : null}
              {outlet && page.showContact ? (
                <>
                  <Badge tone={outlet.open ? "success" : "neutral"}>
                    {outlet.open ? "Open now" : "Closed"}
                  </Badge>
                  {outlet.openDetail ? <span>{outlet.openDetail}</span> : null}
                  {outlet.city ? <span>{outlet.city}</span> : null}
                </>
              ) : null}
            </p>
          </div>
        </div>
        {page.about ? <p className="max-w-prose px-4 pb-4 text-base">{page.about}</p> : null}
      </header>

      {multi && !outlet ? (
        <section aria-labelledby="outlets-h" className="flex flex-col gap-3 px-4 py-6">
          <h2
            id="outlets-h"
            className="text-xl font-semibold"
            style={{ fontFamily: "var(--font-restaurant-heading)" }}
          >
            Choose an outlet
          </h2>
          <ul className="flex flex-col gap-3">
            {outlets.map((o) => (
              <li
                key={o.id}
                className="flex items-center justify-between gap-3 rounded-(--card-radius) border border-border bg-surface p-4"
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <p className="text-lg font-medium">{o.name}</p>
                  {o.address || o.city ? (
                    <p className="flex items-start gap-1.5 text-base text-text-muted">
                      <MapPin className="mt-1 size-4 shrink-0" aria-hidden="true" />
                      {o.address ?? o.city}
                    </p>
                  ) : null}
                  <p className="flex flex-wrap items-center gap-2 text-base">
                    <Badge tone={o.open ? "success" : "neutral"}>
                      {o.open ? "Open now" : "Closed"}
                    </Badge>
                    {o.openDetail ? <span className="text-text-muted">{o.openDetail}</span> : null}
                  </p>
                </div>
                {o.handle ? (
                  <Link
                    href={`/${brand.handle}/${o.handle}`}
                    className="inline-flex min-h-11 shrink-0 items-center rounded-(--button-radius) border border-border-strong px-4 text-base font-medium"
                  >
                    View menu
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {menu ? <PublicMenuView menu={menu} /> : null}

      {outlet && page.showContact && (outlet.address || outlet.weekHours.length > 0) ? (
        <section
          aria-labelledby="visit-h"
          className="flex flex-col gap-3 border-t border-border px-4 py-6"
        >
          <h2
            id="visit-h"
            className="text-xl font-semibold"
            style={{ fontFamily: "var(--font-restaurant-heading)" }}
          >
            Visit
          </h2>
          {outlet.address ? (
            <p className="flex items-start gap-2 text-base">
              <MapPin className="mt-1 size-4 shrink-0" aria-hidden="true" />
              {outlet.address}
            </p>
          ) : null}
          {outlet.weekHours.length > 0 ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-base">
              {outlet.weekHours.map((row) => (
                <React.Fragment key={row.days}>
                  <dt className="font-medium">{row.days}</dt>
                  <dd className="text-text-muted">{row.times}</dd>
                </React.Fragment>
              ))}
            </dl>
          ) : null}
        </section>
      ) : null}

      {Object.entries(page.socialLinks).length > 0 ? (
        <nav aria-label="Social links" className="flex flex-wrap gap-4 px-4 pb-6">
          {Object.entries(page.socialLinks).map(([name, url]) => (
            <a
              key={name}
              href={url}
              rel="noopener noreferrer"
              target="_blank"
              className="min-h-11 py-2 text-base underline underline-offset-4"
            >
              {name.charAt(0).toUpperCase() + name.slice(1)}
            </a>
          ))}
        </nav>
      ) : null}

      <footer className="px-4 pt-4 pb-28 text-center text-sm text-text-muted">
        <Link href="/" className="underline underline-offset-4">
          Powered by Kaleva
        </Link>
      </footer>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface px-4 py-3 pb-safe shadow-float">
        <div className="mx-auto max-w-5xl">
          <Link
            href={`/scan?r=${encodeURIComponent(brand.handle)}${hereHandle ? `&o=${encodeURIComponent(hereHandle)}` : ""}`}
            className="flex min-h-12 w-full items-center justify-center gap-2 sm:mx-auto sm:max-w-md rounded-(--button-radius) bg-restaurant-accent px-4 text-lg font-medium text-restaurant-on-accent"
          >
            <QrCode className="size-5" aria-hidden="true" />
            Scan table QR to order
          </Link>
        </div>
      </div>
    </div>
  );
}
