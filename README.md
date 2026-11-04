# Kaleva

Kaleva is a multi-tenant restaurant operating platform by NexGen FC. Guests find a restaurant's page or scan a table QR code, browse the menu for free and order from their phones. Orders reach the kitchen, the service team and the cashier, and owners see how the business is doing. One platform serves independent restaurants and chains, with strict isolation between them.

**Status:** under construction, phase by phase. Progress is tracked in [docs/progress.md](./docs/progress.md).

## Run it locally

Requirements: Node 24 (see `.nvmrc`) and pnpm (`corepack enable`). A Neon database connection goes in `.env` as `NEON_DB` (see `.env.example` for every variable name). There is no Docker and no local database.

```bash
pnpm install
pnpm db:setup        # once: creates the roles and the application schema, writes generated passwords to .env.local
pnpm db:migrate      # applies the committed migrations
pnpm dev             # http://localhost:3000   (component gallery at /dev/ui)
```

| Command | What it does |
|---|---|
| `pnpm lint`, `pnpm typecheck` | Static checks |
| `pnpm test:unit` | Fast tests, no database |
| `pnpm test:integration`, `pnpm test:isolation` | Tests on Neon. Each test file creates its own uniquely named schema, applies the migrations, and drops only that schema |
| `pnpm build && pnpm e2e` | Playwright journeys against a production build |
| `pnpm db:generate` | Generate a migration after changing a `schema.ts` |
| `pnpm db:verify` | Fail if the schema in code and the committed migrations differ |

Structure: `src/app` (routes, thin), `src/modules/<name>` (domain modules, imported only through `index.ts`), `src/components` (`ui` for shadcn-style primitives, `shared` for Kaleva components), `src/lib` (db, errors, money, time, env, logging), `drizzle` (generated migrations), `tests` (integration, isolation, e2e). Deployment and GitHub setup: [docs/deployment.md](./docs/deployment.md).

## Where to start

Everything about the product is in [docs/](./docs/README.md).

| Read | Why |
|---|---|
| [docs/README.md](./docs/README.md) | Index and reading order |
| [docs/glossary.md](./docs/glossary.md) | Shared vocabulary |
| [docs/prd.md](./docs/prd.md) | What Kaleva must do, phase by phase |
| [docs/progress.md](./docs/progress.md) | The work list: phases, tasks and subtasks, with the rules agents follow |
| [docs/tech-approach/](./docs/tech-approach/README.md) | How it is built |
| [docs/hld/](./docs/hld/README.md) | Design decisions and the reasons for them |
| [docs/ui-ux/](./docs/ui-ux/README.md) | Design system, screens and copy |
| [docs/braindump.md](./docs/braindump.md) | Ideas, assumptions and open questions |

The PRD, tech approach, HLD and UI/UX docs share one numbering scheme, `P.T.S` (phase, topic, item), so the same topic has the same number everywhere. For example `PRD_4.6`, `HLD_4.6`, `Tech_4.6` and `UX_4.6` all describe table sessions.

## Planned stack

Next.js (App Router) and TypeScript, PostgreSQL on Neon with Drizzle, Better Auth, Ably for realtime, Inngest for background jobs, Upstash for rate limiting, Vercel Blob for files, Resend for email, Sentry for errors, Vitest and Playwright for tests, hosted on Vercel. Details are in the [tech approach](./docs/tech-approach/README.md).

## Branches

Two permanent branches only.

| Branch | Environment | Purpose |
|---|---|---|
| `dev` | Development | All work happens here. Commit directly to `dev`. |
| `main` | Production | Protected. Changes arrive only through a pull request from `dev` with all checks passing, merged with a merge commit. |

There are no feature, release or hotfix branches. See `PRD_0.2` in [docs/prd.md](./docs/prd.md).

## Secrets

Never commit secrets. `.env` files are git-ignored, and only `.env.example`, which lists variable names without values, is tracked. Real values live in Vercel and in GitHub secrets.

## Working on Kaleva

1. Pick the next task in [docs/progress.md](./docs/progress.md).
2. Read every ID listed on that task in the PRD, tech approach, HLD and UI/UX docs.
3. Build it on `dev`, with tests, and tick the task off.
4. If something is not decided in the docs, add a question to [docs/braindump.md](./docs/braindump.md) instead of guessing.

## Build by

NEXGEN FC