import { describe, expect, it } from "vitest";
import { s3ObjectUrl, s3PublicBase } from "./s3-url";

const KEY = "org/00000000-0000-0000-0000-000000000000/brand/abcdef0123456789.webp";

describe("s3PublicBase", () => {
  it("uses the endpoint and the bucket name, path style", () => {
    const base = s3PublicBase({
      AWS_ENDPOINT_URL_S3: "https://x.storage.example.com/",
      S3_BUCKET: "media",
    });
    expect(base && s3ObjectUrl(base, KEY)).toBe(`https://x.storage.example.com/media/${KEY}`);
  });

  it("lets S3_PUBLIC_URL_BASE replace it", () => {
    const base = s3PublicBase({
      AWS_ENDPOINT_URL_S3: "https://x.storage.example.com",
      S3_BUCKET: "media",
      S3_PUBLIC_URL_BASE: "https://cdn.example.com/pics/",
    });
    expect(base && s3ObjectUrl(base, KEY)).toBe(`https://cdn.example.com/pics/${KEY}`);
  });

  it("is null when nothing is configured or the address is not a web address", () => {
    expect(s3PublicBase({})).toBeNull();
    expect(s3PublicBase({ S3_PUBLIC_URL_BASE: "ftp://example.com" })).toBeNull();
    expect(s3PublicBase({ S3_PUBLIC_URL_BASE: "not a url" })).toBeNull();
  });
});
