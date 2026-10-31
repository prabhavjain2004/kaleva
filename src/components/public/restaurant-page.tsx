import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { Tr } from "@/components/public/locale-context";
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
        <div className="hero-accent relative h-44 w-full rounded-b-[28px] sm:h-56 lg:h-72">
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
          <div className="relative z-10 -mt-10 flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-4 border-bg bg-surface shadow-float">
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
                    {outlet.open ? <Tr k="page.openNow" /> : <Tr k="page.closed" />}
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
            <Tr k="page.chooseOutlet" />
          </h2>
          <ul className="flex flex-col gap-3">
            {outlets.map((o) => (
              <li
                key={o.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-4 shadow-sm"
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
                      {o.open ? <Tr k="page.openNow" /> : <Tr k="page.closed" />}
                    </Badge>
                    {o.openDetail ? <span className="text-text-muted">{o.openDetail}</span> : null}
                  </p>
                </div>
                {o.handle ? (
                  <Link
                    href={`/${brand.handle}/${o.handle}`}
                    className="inline-flex min-h-11 shrink-0 items-center rounded-full bg-restaurant-accent px-5 text-base font-semibold text-restaurant-on-accent shadow-float transition-transform duration-(--duration-fast) active:scale-95"
                  >
                    <Tr k="page.viewMenu" />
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
          className="mx-4 my-2 flex flex-col gap-3 rounded-2xl border border-border bg-surface p-5 shadow-sm"
        >
          <h2
            id="visit-h"
            className="text-xl font-semibold"
            style={{ fontFamily: "var(--font-restaurant-heading)" }}
          >
            <Tr k="page.visit" />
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
        <nav aria-label="Social links" className="flex flex-wrap gap-2 px-4 py-4">
          {Object.entries(page.socialLinks).map(([name, url]) => (
            <a
              key={name}
              href={url}
              rel="noopener noreferrer"
              target="_blank"
              className="inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-4 text-base font-medium"
            >
              {name.charAt(0).toUpperCase() + name.slice(1)}
            </a>
          ))}
        </nav>
      ) : null}

      <footer className="px-4 pt-4 pb-28 text-center text-sm text-text-muted">
        <Link href="/" className="underline underline-offset-4">
          <Tr k="page.poweredBy" />
        </Link>
      </footer>

      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 px-4 pt-6 pb-safe">
        <div className="mx-auto max-w-5xl">
          <Link
            href={`/scan?r=${encodeURIComponent(brand.handle)}${hereHandle ? `&o=${encodeURIComponent(hereHandle)}` : ""}`}
            className="pointer-events-auto flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-restaurant-accent px-5 text-lg font-semibold text-restaurant-on-accent shadow-overlay transition-transform duration-(--duration-fast) active:scale-[0.98] sm:mx-auto sm:max-w-md"
          >
            <span className="flex size-10 items-center justify-center rounded-full bg-restaurant-on-accent text-restaurant-accent">
              <QrCode className="size-5" aria-hidden="true" />
            </span>
            <Tr k="page.scanToOrder" />
          </Link>
        </div>
      </div>
    </div>
  );
}
