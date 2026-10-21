import { afterAll, beforeAll } from "vitest";
import { overrideDbHandle } from "@/lib/db";
import { setEmailProvider, MemoryEmailProvider } from "@/lib/email";
import { resetMemoryRateLimits } from "@/lib/ratelimit";
import { createTestDb, type TestDb } from "./test-db";

/**
 * Wires a test file to its own schema on Neon: creates it, applies the migrations, points the
 * whole data layer and email at it, and drops only that schema afterwards.
 */
export function withTestDatabase(): { db: () => TestDb; mail: MemoryEmailProvider } {
  let t: TestDb | undefined;
  const mail = new MemoryEmailProvider();
  beforeAll(async () => {
    t = await createTestDb();
    overrideDbHandle(t.app);
    setEmailProvider(mail);
    resetMemoryRateLimits();
  });
  afterAll(async () => {
    overrideDbHandle(undefined);
    setEmailProvider(undefined);
    await t?.drop();
  });
  return {
    db: () => {
      if (!t) throw new Error("Test database is not ready");
      return t;
    },
    mail,
  };
}
