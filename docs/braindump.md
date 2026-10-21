# Braindump

Claude's whiteboard. Scratch space for ideas, assumptions, risks and open questions. Nothing here is a decision. When something is settled it moves into the PRD, HLD, tech approach or UX docs with an ID, and gets crossed out here.

Agents may add to **Questions** when a document does not decide something (see `progress.md`, rule 9).

---

## Decisions the owner has already given (for quick reference)

- Production SaaS from the first commit. No pilot wording anywhere.
- Two Git branches only: `dev` and `main`. Work on `dev`, release by pull request into `main`.
- Neon for the database, Vercel for deployment.
- Access: Super Admin (only platform role), restaurant Admin (several allowed), Staff with permission sets. Customer is public.
- Table session is a shared "room": created by the first order, shared by everyone who scans the same table, one bill, closes when fully paid or staff close it. Closed is view-only.
- Ordering lock when the bill is requested. Anyone who scans can join.
- "Staff confirm orders" is an Admin switch per outlet, on by default.
- Prices include or exclude tax is an Admin setting, default exclude.
- Dine-in only. Cash and manual payments first. English only at launch.
- Landing page at `/`, staff sign in from it. Every restaurant gets `domain/<handle>` (case-insensitive) with famous dishes, full menu and a scan button. Menu viewing is free.
- Chains: one brand page with an outlet list, plus a page per outlet.
- Customer phone OTP is the target but **not built now**. Name and phone are collected, unverified.
- No sprints. Phases in `progress.md` replace them.
- pnpm is the only package manager.
- No Docker and no local database. Development and all tests run on the Neon database configured in `.env`.
- Build runs commit locally on `dev` and never push. The owner reviews and pushes.
- After everything is built, migrations are applied to Neon and the real running app is verified end to end (`progress.md`, section "Final — Real-server verification").

---

## Assumptions I made that you have not confirmed

Each is written into the docs as `[Proposed]` or as a default. Tell me which to change.

1. **Owner flag.** One Admin per organisation is the Owner, used only for subscription, ownership transfer and deletion.
2. **Staff can edit an order before confirming it** (swap a sold-out item) and the customer is told. `PRD_5.2.2`.
3. **Cancellation cutoff.** Staff with the cancel permission can cancel until preparation starts. After that only the void permission, flagged as waste. `PRD_5.7.1`.
4. **Bill freezes at the first payment.** `PRD_6.2.2`.
5. **Discount limits** live on the permission set. Above the limit, an approver re-enters their password on the same device. `PRD_6.3.1`.
6. **Tax defaults.** Calculation order, per-line rounding and a round-off line are proposals until the accountant confirms. `PRD_6.1.2`.
7. **A session closes automatically** when every order was rejected or cancelled and nothing is owed (`no_billable_orders`), and cannot close by payment while an order is still waiting for confirmation. `PRD_6.5`.
8. **Customer step collects both a name and a phone number as required fields**, even though the phone is unverified for now. That keeps the flow the same when OTP arrives. If you would rather skip the phone until OTP exists, change `PRD_4.5.1`.
9. **Handle rules:** 3 to 40 characters, lowercase letters, digits and single hyphens, reserved product words, old handles keep redirecting. `PRD_2.3.1`.
10. **QR token storage:** hashed for lookup plus an encrypted copy so an owner can download the same QR again. `Tech_2.4.2`.
11. **Featured dishes** are chosen by the owner, up to about eight. `PRD_3.7.1`.
12. **No separate staging environment.** `dev` is the development environment. `HLD_0.2.2`.
13. **Visual identity** (ticket-slip motif, teal and turmeric, IBM Plex and Bricolage Grotesque, four restaurant theme presets) is a proposal. `UX_0.1`, `UX_0.6`.
14. **Placeholder domain.** Mockups use "kaleva.example". The real domain is not chosen.
15. **Customer receipts** are available through an expiring link.

---

## Questions

Answer when you can. The default in brackets is what the docs assume.

| # | Question | Default |
|---|---|---|
| Q1 | What is the product domain name? Needed for QR links, handle URLs and email. | none yet |
| Q2 | Expected size: how many restaurants, outlets and peak simultaneous orders? Sizes realtime, database and plan limits. | not sized |
| Q3 | Who may onboard a restaurant: only the Owner, or any Admin? | Owner |
| Q4 | Will NexGen FC set restaurants up for them? If yes, define the audited access it needs. | No, self-service |
| Q5 | Do you have a chartered accountant for GST and invoice format? Blocks Phase 6 release. | not arranged |
| Q6 | Service charge: off by default? | Off |
| Q7 | Data policy: how long to keep order and bill data, can owners export and delete? | financial records 8 years, owners can export |
| Q8 | Online payments: does each restaurant use its own gateway account, or does Kaleva collect for them? Changes onboarding, reconciliation and compliance. | undecided |
| Q9 | Should a customer's device stay verified between visits once OTP exists? | undecided |
| Q10 | Which OTP provider and route (SMS, WhatsApp)? India needs DLT registration for SMS. | undecided |
| Q11 | Should the owner be able to hide unavailable dishes from the public page, or only dim them? | dim with "Sold out" |
| Q12 | Do you want a restaurant directory or search on the landing page ("find a restaurant")? | No |
| Q13 | Do kitchen devices need a locked-down mode (a tablet signed in as a station that cannot leave the board)? | Not in the first release |
| Q14 | Is Hindi needed soon after launch? Affects menu storage and fonts early. | later (`PRD_9.7`) |
| Q15 | Plans and pricing: any early idea of limits (outlets, staff, orders)? | not defined |
| Q16 | Should customers see a running total of what the whole table has ordered, or only their own orders and the bill later? | whole table's orders, names only |

---

## Ideas parking lot

Nothing here is planned.
- Show "popular this week" on the public page from real order counts instead of owner-picked dishes.
- A short numeric table code printed under each QR as a fallback when a camera will not scan. Needs rate limits because codes are guessable.
- WhatsApp order updates for customers, once phone numbers are verified.
- Auto-reset sold-out items each morning, per item or per category.
- Kitchen display "expo" mode that shows only orders where some stations are ready and others are not.
- Table-side tip prompt after paying.
- Split-bill by seat with named guests ("Guest 2" renamed to "Ravi").
- Restaurant page analytics: views, scans, conversion from visit to order.
- A "scan history" so a returning customer can reopen the last restaurant page.
- Public API and webhooks for chains with their own systems.
- Offline-tolerant kitchen board that keeps showing the last tickets and queues status changes.
- QR code styles with the restaurant logo, checked for scan reliability.
- Menu photo import (photograph a printed menu, review extracted items).

---

## Risks and things to verify when work starts

- **Better Auth organisation plugin.** Decided to use custom tenancy tables. Re-check at the start of Phase 1 and write an ADR (`Tech_1.1.6`).
- **Neon region.** Confirm a Mumbai region exists on the chosen plan, and turn off scale-to-zero for production.
- **Shared database for tests.** Tests run in per-run schemas on the one Neon database in `.env` (`HLD_0.4.4`). That is safe for existing data only if every run drops just its own schema. Also confirm that this database is the development one before any release, because roles (`kaleva_owner`, `kaleva_app`) are shared across the whole database and the final verification applies migrations to its main schema.
- **Test speed on Neon.** Tests talk to a remote database, so they are slower than local ones and need generous timeouts. Keep unit tests free of the database so the fast loop stays fast.
- **Parallel workers.** Each worker needs its own schema name. Confirm the schema-per-worker helper cannot collide.
- **Driver choice.** `neon-http` cannot run interactive transactions. Confirm the `neon-serverless` pool works on the Vercel runtime used, including the WebSocket setup.
- **RLS and roles.** Make sure the runtime role is not a table owner and has no `BYPASSRLS`. Test with raw SQL.
- **`ON CONFLICT` on a partial unique index.** The conflict target must repeat the index predicate. Prove it in a concurrency test before building on it (`Tech_4.6.2`).
- **Ably capabilities and cost.** Check channel naming and token scopes against current limits.
- **Browser camera and iOS.** The scan button needs HTTPS and a user tap. Test on real iPhones and mid-range Android phones.
- **Sound and wake lock on kitchen tablets.** Autoplay rules and the Wake Lock API differ by browser. Test on the actual tablets used.
- **Vercel Pro.** Required for commercial use. Per-minute cron may need Pro, which is why the outbox sweeper uses Inngest.
- **Vercel Blob public store.** Confirm what access options exist before choosing it for private documents in Phase 9.
- **GST.** Per-line rounding, service charge taxability, invoice numbering and composition-scheme restaurants all need the accountant.
- **Veg and non-veg marks.** Confirm the current official marks before drawing them.
- **Phone data.** India's data protection rules apply to stored phone numbers. Keep the privacy notice, consent and retention decisions ahead of any marketing use.
- **SMS pumping.** When OTP arrives, bots can run up SMS cost. The limits in `Tech_9.8.3` are the minimum.

---

## Documentation housekeeping notes

- `docs/building-plan.md` is the old sprint plan. It is kept for history and marked as replaced by the phase documents and `progress.md`.
- `docs/onboarding-ux.md` is the detailed onboarding flow. `PRD_2.1` and `UX_2.1` summarise it.
- Topic numbers (`P.T`) are the same in the PRD, tech approach, HLD, UX docs and `progress.md`. If a topic is added, add it to all sets and keep numbers aligned. Skip a number in a set that has nothing to say about it.
- Status words in the docs: `[Decided]`, `[Proposed]`, `[Future scope]`, `[Open]`.

---

## Autonomous decisions

Choices made during the autonomous build, with the reason. Each is easy to reverse unless noted. The final list is repeated in the Handover section.

| # | Phase | Decision | Reason |
|---|---|---|---|
| A1 | 0 | Next.js 16 (current), React 19, TypeScript 6, Tailwind 4, Zod 4, Vitest 5, Drizzle 0.45 with drizzle-kit 0.31, pnpm 12. All pinned exactly. The `middleware` file is called `proxy.ts` in Next 16. | These were the current releases. Next 16 ships its own docs in `node_modules/next/dist/docs`. |
| A2 | 0 | The `cacheComponents` mode is **off**. Pages use the previous model (`force-dynamic`, `unstable_cache` with tags, `revalidateTag`). | The docs describe tags and revalidation (`Tech_3.2.4`, `Tech_4.1.3`). The previous model is simpler to reason about and matches them. |
| A3 | 0 | The application schema is named `kaleva`, not `public`. The runtime and owner roles have it as their default `search_path`. | The Neon database is shared. A named schema keeps Kaleva's tables apart from anything else and lets tests use their own schemas. |
| A4 | 0 | The Neon connection in `.env` is a single variable, `NEON_DB` (the pooled URL of the project role). The direct URL is derived by removing `-pooler`. The runtime and owner URLs are derived from it with the generated role passwords in `.env.local`. The project role is used only to create roles and schemas. | Matches the variables actually present. `env.ts` and `.env.example` accept explicit `DATABASE_URL` and `DATABASE_URL_UNPOOLED` for Vercel. |
| A5 | 0 | Test isolation is **one schema per test file** (a superset of per run and per worker). The helper creates `kt_<time>_<random>`, applies all migrations as one multi-statement query as `kaleva_owner`, and drops only that schema. `pnpm db:clean-test-schemas` removes leftovers older than two hours, matching the prefix only. | Safe on a shared database. One round trip per migration set keeps it fast on a remote database. |
| A6 | 0 | Row-level security uses the settings `app.org_id` and `app.branch_ids` (a comma list or `*`), read with `current_setting(..., true)`. A missing setting yields no rows. The table owner is not forced through RLS (no `FORCE ROW LEVEL SECURITY`), so fixtures can be arranged as `kaleva_owner`. | Fail closed for the runtime role. Tests that prove RLS always run as `kaleva_app`. |
| A7 | 0 | `idempotency_records` is an infrastructure table without `organization_id`. The tenant is carried in the scope string. `outbox_events` has `organization_id` and gets RLS in Phase 1. | The idempotency key must work for public, unauthenticated requests (orders from a table QR). |
| A8 | 0 | Contrast checks changed four colours so every text pair reaches 4.5:1 as `UX_0.6.2` requires: Green 600 `#187A41`, Amber 600 `#9C5A00`, Blue 600 `#2761CC`, and the Saffron accent `#B45A0A`. `docs/ui-ux/phase-0-foundation.md` was updated. | The original values measured 4.1 to 4.2 against white. A test now guards every pair. |
| A9 | 0 | The `/dev/ui` gallery is open in development and on Vercel previews, closed when `VERCEL_ENV=production`, and closed on a plain local production build unless `ENABLE_DEV_UI=1`. | Satisfies "404 in production" while still allowing the Playwright run against a local production build. |
| A10 | 0 | Veg, non-veg and egg marks use a square outline with a circle (veg, egg) or triangle (non-veg), coloured by status tokens. | Unreviewed: confirm the current official marks and colours before release (see Risks). |
| A11 | 0 | Sentry is wired but only starts when `SENTRY_DSN` is set. Source-map upload is not configured. | No account yet. Needs a human (H.4). Unverified without a DSN. |
| A12 | 0 | The CI workflow uses a temporary Neon branch only when `NEON_API_KEY` exists. Otherwise it uses per-run schemas. The branch steps are untested. | No API key available (H-list). |
