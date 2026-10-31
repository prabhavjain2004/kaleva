# Deployment, environments and required checks

This file holds the parts of `Tech_0.2` and `Tech_0.4` that need a human or an external account. The owner does these. Nothing here is automated by the build agent.

## Branches and release (`PRD_0.2`)

Two permanent branches: `dev` (development) and `main` (production). Work is committed to `dev`. A pull request from `dev` into `main`, merged with a **merge commit**, releases to production.

### GitHub rules to apply (H.3, task 0.2.2)

`main` ruleset:

- Require a pull request before merging. Only `dev` may be the head branch.
- Require these status checks: `checks` and `e2e` (from `.github/workflows/ci.yml`). Together they run lint, typecheck, migration check, unit, integration, tenant-isolation, dependency audit, build and the Playwright smoke test.
- Allow merge commits only. Disable squash and rebase merging.
- Block force pushes and deletion. Block direct pushes.

`dev` ruleset: block force pushes and deletion. Make `dev` the default branch.

Also turn on in repository settings: Dependabot alerts and security updates, secret scanning and push protection (`Tech_0.4.4`). `.github/dependabot.yml` is already in the repository.

## Required checks for `main` (task 0.4.6)

lint · typecheck · unit · integration · isolation suite · migration check · build · e2e smoke. Coverage is enforced as a high threshold on the critical modules (pricing, billing, state machines, permissions), not as one global number (`Tech_0.4.3`).

## Vercel (H.2, task 0.2.3)

1. Create one Vercel project linked to the GitHub repository. Production branch `main`. `dev` deploys as a branch deployment; give it a stable alias such as `dev.<domain>`.
2. Scope variables per environment: **Production** (used by `main`) and **Preview** (used by `dev`). Never share secrets between them.
3. Set the variables listed in `.env.example`. At minimum: `NEON_DB` is not needed at runtime. Set `DATABASE_URL` (the `kaleva_app` pooled URL) and `DATABASE_URL_UNPOOLED` (the `kaleva_owner` direct URL) for each environment, plus `APP_URL`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_ENVIRONMENT`, `AUTH_SECRET`, `DATA_ENCRYPTION_KEY`, `PAYLINK_SIGNING_SECRET`, `QR_PEPPER`, `CRON_SECRET`.
4. Run migrations before the new version takes traffic: add `pnpm db:migrate` as the first step of the build command (`pnpm db:migrate && pnpm build`) or as a GitHub deployment step. Migrations are backward compatible (`HLD_0.2.4`).
5. Vercel Pro is required before real restaurants use the product (the Hobby plan is non-commercial).
6. `/dev/ui` is closed when `VERCEL_ENV=production` and open on previews. Do not set `ENABLE_DEV_UI` in Production.

## Neon (H.1, task 0.2.4)

- The database in `.env` is used for development and tests. Before release, confirm it is the **development** database and create a separate **production branch** with its own connection settings.
- Run `pnpm db:setup` once per database (it is idempotent). It creates the roles `kaleva_owner` (runs migrations, owns the tables) and `kaleva_app` (runtime role: owns nothing, no `BYPASSRLS`) and the application schema `kaleva`. Passwords are generated into `.env.local` locally; for production create them in a password manager and set them in Vercel.
- Production: choose a region close to India (Mumbai if the plan offers it) and turn off scale-to-zero.
- **Optional, needs a human:** a Neon API key lets CI use a throwaway branch per run instead of per-run schemas in the shared development database. Add the secret `NEON_API_KEY` and the variable `NEON_PROJECT_ID` in GitHub. The workflow steps exist and skip themselves when the key is missing. They are **not verified** without a key.

## Sign in with Google (staff and customers)

Optional for staff, and needed for customers to order with Google. The "Continue with Google" button appears on the staff sign-in and sign-up pages, and on the sheet a customer sees when placing their first order, only when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are both set. Staff and customers are separate sign-in areas, so each environment needs **two** redirect URIs on the same Google client.

1. In Google Cloud Console, open **APIs & Services > OAuth consent screen** and set the app name, support email and (for production) the authorised domain. Add the scopes `openid`, `email` and `profile` (no sensitive scopes are needed).
2. Open **APIs & Services > Credentials > Create credentials > OAuth client ID**, application type **Web application**.
3. Fill the two lists, one entry per environment, with no trailing slash and no path in the origin:

   | Environment | Authorised JavaScript origin | Authorised redirect URI |
   |---|---|---|
   | Local | `http://localhost:3000` | `http://localhost:3000/api/auth/callback/google` and `http://localhost:3000/api/customer-auth/callback/google` |
   | Dev deployment | `https://<dev alias>` | `https://<dev alias>/api/auth/callback/google` and `https://<dev alias>/api/customer-auth/callback/google` |
   | Production | `https://<domain>` | `https://<domain>/api/auth/callback/google` and `https://<domain>/api/customer-auth/callback/google` |

   The staff redirect URI is `APP_URL` followed by `/api/auth/callback/google` and the customer one is `APP_URL` followed by `/api/customer-auth/callback/google`. Both must match each environment's `APP_URL` exactly (scheme, host and port). Without the customer one, Google refuses the return and customers cannot sign in to order.
4. Copy the client ID and secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (`.env` locally, Vercel for deployments). Google can take from five minutes to a few hours to accept new settings.
5. While the consent screen is in **Testing**, only the test users you add can sign in. Publish it before real use.

A staff Google sign-in attaches itself to an existing account only when that account's email is already verified; an unverified password account is never linked (`docs/braindump.md`, A88). Customers have no password accounts, so nothing is linked for them.

## GitHub secrets for CI

`NEON_DB`, `KALEVA_APP_PASSWORD`, `KALEVA_OWNER_PASSWORD` (for the development database). Optional: `NEON_API_KEY`, and the variables `NEON_PROJECT_ID` and `E2E_BASE_URL` (the dev deployment URL for the smoke test).

## Accounts to create when their phase starts (H.4)

Sentry (Phase 0), Resend and Upstash Redis (Phase 1), Vercel Blob (Phase 3), Ably and Inngest (Phase 5). Every one is optional at run time: the app has a local stand-in for each (`docs/braindump.md`, Handover).
