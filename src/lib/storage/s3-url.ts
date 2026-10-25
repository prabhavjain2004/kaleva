/**
 * Where pictures in an S3-compatible bucket are read from. Kept free of imports so `next.config.ts` can use it to allow
 * the host for optimised images. The default is the path-style address `{endpoint}/{bucket}`, which is how a public
 * Neon bucket serves objects; `S3_PUBLIC_URL_BASE` replaces it when something else (a CDN) sits in front.
 */
export function s3PublicBase(env: {
  AWS_ENDPOINT_URL_S3?: string | undefined;
  S3_BUCKET?: string | undefined;
  S3_PUBLIC_URL_BASE?: string | undefined;
}): URL | null {
  const raw =
    env.S3_PUBLIC_URL_BASE?.trim() ||
    (env.AWS_ENDPOINT_URL_S3 && env.S3_BUCKET
      ? `${env.AWS_ENDPOINT_URL_S3.trim().replace(/\/+$/, "")}/${env.S3_BUCKET.trim()}`
      : "");
  if (!raw) return null;
  try {
    const url = new URL(raw);
    url.pathname = url.pathname.replace(/\/+$/, "");
    return url.protocol === "https:" || url.protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}

/** The address of one stored file. */
export function s3ObjectUrl(base: URL, key: string): string {
  return `${base.origin}${base.pathname}/${key}`;
}
