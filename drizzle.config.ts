import { defineConfig } from "drizzle-kit";

// Migrations are generated from the schema files and committed (Tech_0.3.2).
// They are applied by scripts/db-migrate.ts over the direct connection, never with `drizzle-kit push`.
export default defineConfig({
  dialect: "postgresql",
  schema: ["./src/lib/**/schema.ts", "./src/modules/*/schema.ts"],
  out: "./drizzle",
  casing: "snake_case",
  strict: true,
  verbose: true,
});
