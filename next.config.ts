import type { NextConfig } from "next";
import { assertEnvironment } from "./src/lib/env";

// The build fails early when a required variable is missing or malformed (Tech_0.5.1).
assertEnvironment();

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  serverExternalPackages: ["pino", "ws"],
};

export default nextConfig;
