export const dynamic = "force-dynamic";

/** Liveness: the app process is up. No dependencies are touched (Tech_0.5.5). */
export function GET() {
  return Response.json(
    {
      status: "ok",
      commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
      environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
    },
    { headers: { "cache-control": "no-store" } },
  );
}
