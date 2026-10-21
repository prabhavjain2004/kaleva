/**
 * Deployment flags. The component gallery at /dev/ui exists in development and preview
 * deployments only and returns 404 in production (Tech_0.6.5).
 */
export function devUiEnabled(env: Record<string, string | undefined> = process.env): boolean {
  if (env.VERCEL_ENV === "production") return false;
  if (env.ENABLE_DEV_UI === "1") return true;
  if (env.VERCEL_ENV === "preview" || env.VERCEL_ENV === "development") return true;
  // A local `next start` has NODE_ENV=production but no VERCEL_ENV: stay closed unless asked.
  return env.NODE_ENV !== "production";
}
