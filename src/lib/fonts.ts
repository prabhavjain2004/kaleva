import {
  Archivo,
  Bricolage_Grotesque,
  IBM_Plex_Mono,
  IBM_Plex_Sans,
  Karla,
  Noto_Sans_Devanagari,
  Playfair_Display_SC,
} from "next/font/google";

/**
 * Fonts (UX_0.6.3, Tech_0.6.2): self-hosted by next/font, display swap, only the weights in use.
 * The interface fonts load everywhere. The restaurant theme fonts are not preloaded: only the
 * public restaurant pages that choose them apply their class.
 */
export const plexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
  variable: "--font-plex-sans",
});

export const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "swap",
  variable: "--font-plex-mono",
});

/** Landing page headings only. */
export const bricolage = Bricolage_Grotesque({
  subsets: ["latin"],
  weight: ["600", "700"],
  display: "swap",
  variable: "--font-bricolage",
});

export const playfair = Playfair_Display_SC({
  subsets: ["latin"],
  weight: ["400", "700"],
  display: "swap",
  preload: false,
  variable: "--font-playfair",
});

export const karla = Karla({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  display: "swap",
  preload: false,
  variable: "--font-karla",
});

export const archivo = Archivo({
  subsets: ["latin"],
  weight: ["600", "800"],
  display: "swap",
  preload: false,
  variable: "--font-archivo",
});

/** Hindi text on the guest screens (UX_9.7.1). Loaded only where it is used. */
export const notoDevanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari", "latin"],
  weight: ["400", "500", "600"],
  display: "swap",
  preload: false,
  variable: "--font-devanagari",
});

export const interfaceFontClasses = `${plexSans.variable} ${plexMono.variable} ${bricolage.variable}`;
export const restaurantFontClasses = `${playfair.variable} ${karla.variable} ${archivo.variable}`;
