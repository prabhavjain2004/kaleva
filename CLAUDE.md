# Kaleva: instructions for any Claude session

Read [docs/README.md](./docs/README.md) and [docs/progress.md](./docs/progress.md) first, then follow the rules in `progress.md`. The glossary is [docs/glossary.md](./docs/glossary.md). Pick up the first subtask that is not `[x]`, `[-]` or `[!]`.

## Key constraints

- **Work on `dev` only. Commit locally. Never push.** No `git push`, no pull requests, nothing on `main`, no other branches, no force, no history rewriting. The owner reviews and pushes. Check `git status` before every commit.
- **Never expose `.env`.** It holds the Neon connection. List variable names only. Never print, echo, log, copy or commit a value. Generated secrets go in `.env.local` (git-ignored). Add only names to `.env.example`.
- **pnpm only.** No npm or yarn. Exact versions are pinned and `pnpm-lock.yaml` is committed. On this machine call pnpm through `C:\Users\aadim\pn.sh` from Git Bash, or `pnpm` from PowerShell.
- **Tests run on Neon, in per-run schemas.** No Docker, no local database. Each test file creates its own uniquely named schema (`kt_...`), applies the migrations, and drops only that schema. Never touch, drop or alter anything you did not create in that run. Runtime and RLS tests run as `kaleva_app`, which owns nothing and has no `BYPASSRLS`.
- **No phone OTP.** Phone verification (4.5.6, 9.8) is future scope. Phase 4 only collects a name and phone and stores the phone unverified.
- **No guessing.** If a document does not decide something, pick the safest default, record it in `docs/braindump.md` and on the task, and carry on if it is easy to reverse.
- Money is integer paise. The server decides prices, availability, permissions and totals. Fail closed. Idempotent retries. Events go through the outbox. Tenant isolation is enforced twice: the scoped data layer and Postgres RLS.
- Use the user-facing words in `UX_0.1.4`. No raw hex colours in components (tokens only). No emoji as icons. No "pilot" wording.
- Every new endpoint, Server Action and service function goes into the tenant-isolation registry with a cross-tenant negative test.
- Next.js 16 differs from older versions (for example `proxy.ts` replaced `middleware.ts`). Read `node_modules/next/dist/docs/` before using an API from memory.

## Commands

| Command                                                   | Purpose                                                          |
| --------------------------------------------------------- | ---------------------------------------------------------------- |
| `pnpm dev` / `pnpm build` / `pnpm start`                  | Run the app                                                      |
| `pnpm lint` / `pnpm typecheck`                            | Static checks                                                    |
| `pnpm test:unit`                                          | Fast tests, no database                                          |
| `pnpm test:integration` / `pnpm test:isolation`           | Tests on Neon in per-run schemas                                 |
| `pnpm e2e`                                                | Playwright against a local production build (`pnpm build` first) |
| `pnpm db:setup`                                           | Create roles and the main schema (idempotent)                    |
| `pnpm db:generate` / `pnpm db:migrate` / `pnpm db:verify` | Generate, apply and check migrations                             |
| `pnpm db:doc-check`                                       | Check docs/schema.md against the migrations (throwaway schema)   |
| `pnpm db:clean-test-schemas`                              | Remove stale test schemas from crashed runs                      |
