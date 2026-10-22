import type { Metadata } from "next";
import dynamic from "next/dynamic";

export const metadata: Metadata = { title: "Scan your table", robots: { index: false, follow: false } };

// The scanner and its decoder load only here, so no other page pays for them (Tech_4.3.3).
const Scanner = dynamic(() => import("@/components/public/scanner").then((m) => m.Scanner));

/** The only page where the camera is allowed. `r` and `o` say which restaurant page the person came from, to go back to. */
export default async function ScanPage({ searchParams }: { searchParams: Promise<{ r?: string; o?: string }> }) {
  const sp = await searchParams;
  const safe = (v: string | undefined) => (v && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(v) && v.length <= 40 ? v : null);
  const handle = safe(sp.r);
  const outlet = safe(sp.o);
  const closeHref = handle ? (outlet ? `/${handle}/${outlet}` : `/${handle}`) : "/";
  return <Scanner closeHref={closeHref} />;
}
