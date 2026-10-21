import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const rawDbClients = {
  group: ["@neondatabase/serverless", "drizzle-orm/neon-serverless", "drizzle-orm/neon-http", "pg"],
  message: "Import the database client only inside src/lib/db. Use the scoped data layer.",
};

const deepModuleImport = {
  group: ["@/modules/*/*"],
  message:
    "Import a module only through its index: @/modules/<name>. Never from its internal files.",
};

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "drizzle/**", "coverage/**"]),
  {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "no-restricted-imports": ["error", { patterns: [rawDbClients, deepModuleImport] }],
    },
  },
  {
    // Tests may reach into the module they test, but never use the raw client.
    files: ["tests/**", "**/*.test.ts", "**/*.test.tsx"],
    rules: { "no-restricted-imports": ["error", { patterns: [rawDbClients] }] },
  },
  {
    // The only places allowed to touch the raw database client.
    files: ["src/lib/db/**", "scripts/**", "tests/support/**", "drizzle.config.ts"],
    rules: { "no-restricted-imports": "off" },
  },
]);
