import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const rawDbClients = {
  group: ["@neondatabase/serverless", "drizzle-orm/neon-serverless", "drizzle-orm/neon-http", "pg"],
  message: "Import the database client only inside src/lib/db. Use the scoped data layer.",
};

const deepModuleImport = {
  // `schema` files are side-effect-free table definitions. Joins across modules need the tables, and
  // going through an index pulls in services that register things when they load, which creates
  // import cycles (braindump A57).
  group: ["@/modules/*/*", "!@/modules/*/catalog", "!@/modules/*/client", "!@/modules/*/schema"],
  message:
    "Import a module only through its index: @/modules/<name>. Never from its internal files (tables may be imported from @/modules/<name>/schema).",
};

// Inside a module, reaching into another module by a relative path would bypass its index.
// Schema files may reference another module's tables (for foreign keys) and the platform module
// reads tenant tables through the platform role by design.
const relativeParentImport = {
  group: ["../*", "../../*/*"],
  message: "Import another module only through its index: @/modules/<name>.",
};

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores(["public/**", ".next/**", "out/**", "build/**", "next-env.d.ts", "drizzle/**", "coverage/**"]),
  {
    rules: {
      // User-supplied text is rendered as plain text, never as HTML (Tech_1.8.3).
      "react/no-danger": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "no-restricted-imports": ["error", { patterns: [rawDbClients, deepModuleImport] }],
    },
  },
  {
    files: ["src/modules/**/*.{ts,tsx}"],
    ignores: ["src/modules/**/schema.ts", "src/modules/platform/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [rawDbClients, deepModuleImport, relativeParentImport] },
      ],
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
