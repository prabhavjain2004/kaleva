/**
 * Migration consistency check used in CI (Tech_0.3.2). Fails when the schema in code has
 * changes that no committed migration contains, or when the migration history is inconsistent.
 * It never connects to a database. The comparison runs in a git-ignored scratch folder so the
 * committed migrations are never touched.
 */
import { cpSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const bin = join("node_modules", "drizzle-kit", "bin.cjs");
const scratch = ".drizzle-check";
const out = `${scratch}/out`;

function run(args: string[]) {
  return spawnSync(process.execPath, [bin, ...args], { encoding: "utf8" });
}

const check = run(["check"]);
if (check.status !== 0) {
  console.error(check.stdout, check.stderr);
  console.error("Migration history is inconsistent.");
  process.exit(1);
}

rmSync(scratch, { recursive: true, force: true });
try {
  cpSync("drizzle", out, { recursive: true });
  const configPath = `${scratch}/drizzle.config.json`;
  writeFileSync(
    configPath,
    JSON.stringify({
      dialect: "postgresql",
      schema: ["./src/lib/**/schema.ts", "./src/modules/*/schema.ts"],
      out,
      casing: "snake_case",
      strict: true,
    }),
  );
  const gen = run(["generate", "--config", configPath, "--name", "drift_check"]);
  const output = `${gen.stdout}\n${gen.stderr}`;
  if (!/No schema changes/i.test(output)) {
    console.error(output);
    console.error(
      "The schema in code differs from the committed migrations. Run `pnpm db:generate` and commit the result.",
    );
    process.exit(1);
  }
  console.log("migrations: consistent with the schema in code");
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
