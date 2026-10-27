import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readMigrations } from "./admin";

const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const LF = 'CREATE TABLE "a" ("id" integer);--> statement-breakpoint\nALTER TABLE "a" ADD COLUMN "b" text;\n';
const CRLF = LF.replace(/\n/g, "\r\n");

let dir: string | undefined;
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

function withMigration(text: string) {
  dir = mkdtempSync(join(tmpdir(), "kaleva-migrations-"));
  mkdirSync(join(dir, "meta"));
  writeFileSync(join(dir, "meta", "_journal.json"), JSON.stringify({ entries: [{ tag: "0000_a" }] }));
  writeFileSync(join(dir, "0000_a.sql"), text);
  return readMigrations(dir)[0]!;
}

describe("migration hashes ignore line endings only", () => {
  it("record the LF hash, the same as before for a file checked out with LF", () => {
    const m = withMigration(LF);
    expect(m.hash).toBe(sha(LF));
  });

  it("give a CRLF checkout the same recorded hash, and accept the one a CRLF machine recorded earlier", () => {
    const m = withMigration(CRLF);
    expect(m.hash).toBe(sha(LF));
    expect(m.equivalentHashes).toContain(sha(LF));
    expect(m.equivalentHashes).toContain(sha(CRLF));
  });

  it("do not accept a real change to the text", () => {
    const m = withMigration(LF.replace('"b" text', '"c" text'));
    expect(m.equivalentHashes).not.toContain(sha(LF));
    expect(m.equivalentHashes).not.toContain(sha(CRLF));
  });
});
