import type { NextConfig } from "next";
import { assertEnvironment } from "./src/lib/env";

// The build fails early when a required variable is missing or malformed (Tech_0.5.1).
assertEnvironment();

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Development only: lets a phone on the same home Wi-Fi open the dev server by the computer's network address.
  // Next.js otherwise blocks dev assets and hot reload for any host but localhost. This is the private 192.168 range.
  allowedDevOrigins: ["192.168.*.*"],
  serverExternalPackages: ["pino", "ws", "sharp"],
  images: {
    // Menu and brand pictures come from the public Blob store, or from our own route when no Blob
    // account is connected (Tech_3.3.2). Nothing else may be optimised, so the image endpoint cannot be
    // used to fetch arbitrary addresses.
    remotePatterns: [{ protocol: "https", hostname: "*.public.blob.vercel-storage.com" }],
    localPatterns: [{ pathname: "/api/media/file/**" }],
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 60 * 60 * 24 * 30,
  },
};

export default nextConfig;
