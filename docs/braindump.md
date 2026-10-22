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
| A13 | 1 | Email verification links are signed tokens issued by Better Auth, not database rows. Using one twice changes nothing and cannot sign anyone in. Password reset tokens are single-use rows whose identifiers are stored hashed (`verification.storeIdentifier: hashed`). | That is how the library works. `Tech_1.1.2` asked for single-use hashed tokens; replay of a verification link is harmless because the address is already verified. |
| A14 | 1 | The Content-Security-Policy has two profiles. Pages behind sign-in, the platform console, the auth screens and the API use a per-request nonce with `strict-dynamic`. The landing page and restaurant pages use a policy without a nonce (`'self' 'unsafe-inline'` for scripts) so they can stay static and cached. Framing, base, forms and objects are locked down identically in both. The theme script is an external file (`/theme-init.js`) so no inline script of our own is needed. | A nonce forces dynamic rendering of every page it covers, which would make the public pages slow and uncacheable (`Tech_4.1.3`, `UX_4.2.5`). |
| A15 | 1 | Better Auth's HTTP handler is mounted at `/api/auth/*` but answers only the two email links (`GET verify-email`, `GET reset-password/:token`). Everything else returns 404. Sign-in, sign-up and reset requests go through our own Server Actions. | Our actions add rate limits, the no-enumeration rule and the single wrong-credentials message. The raw endpoints would bypass them. |
| A16 | 1 | The platform data path is the NOLOGIN role `kaleva_platform`. The runtime role may `SET LOCAL ROLE` to it (membership with `INHERIT FALSE, SET TRUE`) but does not inherit its privileges. It has SELECT on tenant tables only through policies scoped to the granted organisation, and full access to the platform-only tables (`platform_admins`, `platform_sessions`), which the runtime role cannot touch at all. | Gives a separate database role (`Tech_1.6.3`) without a second connection pool or password. Residual risk: code running as `kaleva_app` that is able to run arbitrary SQL could switch roles. |
| A17 | 1 | An invitation is looked up by the hash of its emailed token through a dedicated row-level security policy (`app.invite_token_hash`). Once found and validated, the transaction is narrowed to that organisation (`adoptOrganization`) to create the membership. | The accept page has no organisation or session yet. The token is the only authority, so the policy admits exactly one row. |
| A18 | 1 | The active outlet is stored in an `httpOnly` cookie (`kaleva-outlet`). It carries no authority: it is matched against the person's reachable outlets on every use. | `Tech_1.2.2` stores the active organisation on the session; the outlet is a convenience choice and does not need a table. |
| A19 | 1 | Navigation and the home screen point only at screens that exist (`SHIPPED_ROUTES` in `src/modules/access/evaluate.ts`). Each phase adds its routes there. | Nobody should be sent to a page that has not been built, and `UX_1.2.2` says nobody sees an item that leads nowhere useful. |
| A20 | 1 | Neon closes quiet connections. Idle pool connections are dropped after 5 seconds, a client error never crashes the process, and a transaction is retried when the connection was already dead before it began (`retryIfNeverStarted`). A failure after the transaction started is never retried. | Seen during end-to-end runs ("Connection terminated unexpectedly" on `begin`). |
| A21 | 1 | `drizzle-kit` qualifies foreign key targets with `"public".`. The migration runner removes that qualifier when it applies a file (the stored hash covers the committed file). | The application schema is named (`kaleva`, or a per-run test schema), so references must resolve through the search path. |
| A22 | 1 | The invite dialog's "Kitchen counters" field is not shown yet. The data model accepts counter ids; the stations table arrives in Phase 2 (task 2.5), which adds the field and the foreign key. | `UX_1.5.2` shows the field only when a level has ticket permissions, and counters do not exist yet. |
| A23 | 1 | Starter templates: Branch Manager does not include `staff.manage` (it can see the team). `staff.manage` is sensitive, and it never lets someone give more access than they hold. Admins can add it to a copy. | Safer default. Easy to change in `src/modules/access/templates.ts`. |
| A24 | 1 | Passwords: 10 characters minimum for restaurant staff (Better Auth scrypt), 12 for Super Admins (own scrypt). A Super Admin is created by an operator script, there is no sign-up. | `PRD_1.1.1` does not set a length. These are common baselines. |
| A25 | 1 | End-to-end runs (`pnpm e2e`) give the app its own per-run schema on Neon, use the direct (unpooled) connection so the schema is pinned per connection, create a Super Admin for the run, and read emails from a temporary folder. | Keeps the shared database clean and lets the journeys read verification links without an email account. |

---

## Status snapshot (run paused by the owner, 2026-10-22)

The full resume notes are at the end of [progress.md](./progress.md). In short:

- **Committed on `dev` (not pushed):** Phase 0 (`9b26043`) and the Phase 1 backend (`a2ae80e`).
- **Built, tested, not committed:** the Phase 1 screens, proxy and security headers, rate limits, email stand-in, Playwright journeys and the design-guidelines fixes.
- **Started, not tested:** Phase 2 schemas and services (stations, tables and QR, taxes, public page, outlets, onboarding steps). No screens yet.
- **Not started:** Phases 3 to 9 and the final real-server verification.

### More autonomous decisions (Phase 1 hardening and Phase 2 start)

| # | Phase | Decision | Reason |
|---|---|---|---|
| A26 | 2 | Choosing or changing the restaurant handle needs an Admin or someone with `settings.manage`, not only the Owner. | `PRD_2.3.3` says "Admins, or staff whose set includes settings management". Easy to tighten. |
| A27 | 2 | Opening hours are intervals per weekday. An interval whose close is not after its open runs into the next day. An outlet with no hours counts as always open. Overlaps are checked on a circular week. | Matches `UX_2.2.4` ("closes 1:00 am next day") and lets a Sunday night run into Monday. |
| A28 | 2 | The count of orders waiting for confirmation is a registered function (`registerWaitingOrdersCounter`) that answers zero until Phase 5 registers the real one. | The Admin warning dialog needs the number, but orders do not exist yet. |
| A29 | 2 | GST slabs offered to a registered restaurant are 5, 12 and 18 percent, created only if the restaurant has no rates yet. The service charge is off by default. | Unreviewed proposals until the accountant confirms (`HLD_2.6.2`). |
| A30 | 2 | QR tokens are 16 random bytes in base64url. The stored copy is AES-256-GCM encrypted with a key derived from `DATA_ENCRYPTION_KEY`. Lookup will be by SHA-256 hash with a dedicated policy added in Phase 4. | `Tech_2.4.2`. |
| A31 | 2 | The wizard will list only steps whose screens exist. Menu and the guided test order join in Phases 3 and 4. The go-live checklist shows them as not done. | Matches the Phase 2 exit gate ("complete except the menu and test order"). |
| A32 | 1 | The branch-scope policy uses a `CASE` so the uuid cast is never evaluated when the setting is the `*` wildcard. | A probe-table test showed Postgres does not guarantee short-circuit evaluation of `OR`. |

### Risks and notes found while building

- **Shared database and test runs:** editing source files while a long test run is going can break that run. Do not edit `src` during `pnpm test:all` or `pnpm e2e`.
- **Run time:** the integration suite takes about 6 minutes and the Playwright journeys about 10, mostly round trips to Neon. A same-region deployment will be faster.
- **Password exposure incident:** a script error once printed the failing SQL, including a newly generated role password, into the session log. It was a development database role password only. Both role passwords were rotated and scripts now print only a short error.
- **Better Auth versions:** the library is much newer than the documentation pages that were available. The core schema was read from the installed package. Re-check its behaviour when upgrading.
- **Neon connections:** see A20. The pooled host does not keep session settings, so the app pins the search path inside every transaction and relies on the role default for Better Auth's own queries.
- **Things marked unreviewed or unverified without an account or key:** Sentry, the Resend and Upstash adapters, the CI branch-per-run step, the veg and non-veg marks, and all tax defaults.

### Ideas parking lot (added)

- A small "who changed this" panel on every settings screen that reads the audit log for that entity.
- Let a restaurant import its tables from a spreadsheet in the wizard.
- Show the QR print sheet preview inside the wizard with the restaurant's own accent colour.


## Phase 2 decisions (autonomous)

| # | Phase | Decision | Reason |
|---|---|---|---|
| A33 | 2 | Any Admin can run onboarding, not only the Owner. | Open question in onboarding-ux.md section 7. Admins hold every permission anyway. Easy to tighten. |
| A34 | 2 | 'Need help?' opens a dialog that points to another Admin or the NexGen FC email. No support channel is built. | The help channel is undecided. Replace the dialog text when it is. |
| A35 | 2 | Outlet and station foreign keys are composite `(branch_id, organization_id)`. Services also refuse an outlet id they cannot see. | Row-level security with the `*` scope does not check that an outlet belongs to the restaurant; the database now does, as a second layer. |
| A36 | 2 | An id that is not a UUID answers 'not found' before reaching the database. | Stops a malformed form field becoming a database error. |
| A37 | 2 | Table, area and counter pages act on the outlet in the `kaleva-outlet` cookie, which is checked against reachable outlets on every request. | Same convenience-only rule as the outlet switcher (A20 family). |
| A38 | 2 | The wizard asks for one area name and a table count. More areas and exact table names are managed on the Tables screen. | Keeps the step to one decision per screen on a phone. |
| A39 | 2 | The 'is the menu the same at every outlet' answer is stored but not used until Phase 3. | The menu does not exist yet. |
| A40 | 2 | `0002` migration was edited by hand to create the `branches (id, organization_id)` unique constraint before the foreign keys that use it. | drizzle-kit emitted it after them, which fails on a real database. The schema check still passes. |

### Risks and notes

- The tax defaults (GST slabs, service charge off, per-line rounding) remain unreviewed until a chartered accountant confirms them (H.6).
- Logo and cover image upload on the public page waits for Vercel Blob (Phase 3, H.4).
- The QR print layout (two cards across on A4) was checked in the browser, not on paper. A real printer test is still worth doing once a domain is chosen.

### Follow-ups found by the Phase 1 and 2 code review (not fixed yet)

- Creating a restaurant twice with a double-click makes two restaurants; add an idempotency key to `createRestaurantAction`.
- Kitchen-only staff land on an empty Overview because their screens (Phase 5) do not exist yet; revisit when `/app/kitchen` ships.
- `checkHandleAvailability` checks suggestions one after another; batch them into one query.
- `getOnboarding` writes the progress row on first read; move that to organisation creation for old restaurants via a backfill.
- The `kaleva-outlet` cookie has no `secure` flag; set it from `APP_URL` like the platform cookies.

## Phase 3 decisions (autonomous)

| # | Task | Decision | Reason |
|---|---|---|---|
| A41 | 3.1 | "No tax" is a built-in 0% choice that needs no row. Rates the restaurant adds are listed first, so a GST restaurant defaults to its first rate. | A restaurant that is not GST registered has no tax rates, and could not create a dish otherwise. |
| A42 | 3.3 | Pictures are written by the server (Vercel Blob `put`, or local disk without a token), not with a client upload token. The browser crops and shrinks to well under the limit; the server accepts at most 4 MB and always re-encodes to WebP. | Vercel functions accept bodies up to 4.5 MB, so a 5 MB server limit cannot work. The server must decode the picture anyway to remove metadata. The original 5 MB check stays in the browser. |
| A43 | 3.4 | New categories start published; new dishes start as drafts. Import follows the same rule. | A published dish in a draft category was invisible, and the checklist did not tick. A dish's own status is what guests care about. |
| A44 | 3.6 | Service charge is computed on the subtotal as shown, always added on top of prices, taxed per line when taxable. With tax-inclusive prices the tax inside the price is extracted and only a taxable service charge adds tax on top. Round-off to the nearest rupee is shown separately. | Implements `Tech_6.1.2` and `6.1.3` without discounts (Phase 6 adds them). **Unreviewed by an accountant** (H.6); marked in code. |
| A45 | 3.1 | Changing the shared catalogue (categories, dishes, extras, times, import, pictures for dishes) needs the permission at every outlet. Prices, hiding and sold out for one outlet need it at that outlet only. | A manager for one outlet must not change what the other outlets sell. |
| A46 | 3.5 | Import updates a dish that has the same category and name: details are replaced, sizes become the sizes in the file (others are removed), and a group of extras with the same name is replaced by the file's version. The check step lists each of these, including groups shared with other dishes. Pictures are never fetched from web addresses. | Predictable and re-runnable without duplicates. Fetching URLs from a file would be a server-side request risk. |
| A47 | 3.2 | The daily reset of sold out switches is computed when the menu is read (business day of the switch against the business day now), not by a job. | Nothing can be missed if a job is late, and it needs no cross-restaurant write. |
| A48 | 3.3 | Whether a picture is in use is decided by foreign keys: every table that shows a picture points at `media_assets (id, organization_id)`. The cleanup tries to delete week-old pictures and skips those the database refuses. Logo and cover on the public page got the same keys. | A new referencing table is protected as soon as it adds its key; nothing has to remember to register itself. |
| A49 | 3.1 | Reordering uses up and down buttons with a check that the new order names exactly the current siblings. Drag handles are not built. | Keyboard and touch friendly and simple to verify. Drag and drop is an idea for later. |
| A50 | 3.1 | The migration for Phase 3 tables is generated in several small files during the build (`0003` to `0006`). They apply in order and are all additive. | Each task's schema was generated and tested as it was written. |

### Risks and notes (Phase 3)

- Pictures on Vercel Blob need the token (H.4). Without it the local file store is used; on a serverless host that store does not persist, so a token is required before real use.
- `next/image` optimisation of local pictures works only for the local store; Blob URLs are optimised by the allowed host pattern.
- The CSV extras format forbids `; | : [ ]` in names of categories and extras. The check step says so.
- Pricing uses the tax rate in force on the business date of the order time. A dish whose tax rate has no row in force yet is held back from guests rather than priced with a guess; the builder does not yet show a warning for that case (idea below).

### Ideas parking lot (Phase 3)

- Drag handles for reordering dishes and categories.
- Show a warning in the builder when a dish is held back because its tax rate is not in force.
- Fetch pictures from web addresses in the import, behind a safe fetcher with an allow list.
- Choose featured dishes from real sales data once orders exist.

## Phase 4 decisions (autonomous)

| # | Task | Decision | Reason |
|---|---|---|---|
| A51 | 4.4 | Table QR scan resolves by `token_hash` (SHA-256) through a dedicated public lookup policy. Invalid, revoked or disabled tables render the identical neutral message. | Prevents timing attacks or brute force scanning to discover which table tokens exist. |
| A52 | 4.6 | Exactly one live table session per table is enforced by a Postgres partial unique index on `(branch_id, table_id) WHERE state IN ('active', 'bill_requested')`. | Database-level guarantee that concurrent customer orders cannot split a table into separate sessions. |
| A53 | 4.7 | `placeOrder` always re-evaluates the entire cart against server-side prices and availability using the shared `priceCart` engine. Any client-side price tampering immediately returns a 422 with structured issues. | The client cart estimate is purely for user convenience; the server is the single source of truth for pricing. |
| A54 | 4.5 | Guest phone numbers are encrypted at rest with AES-256-GCM, masked in UI rendering, and redacted from structured logs. | Privacy protection for restaurant diners. |
| A55 | 4.8 | Multi-phone ordering sync in Phase 4 uses client-side polling (every 5 seconds) against `/api/session/orders`. | Keeps client implementation simple and robust ahead of Ably realtime push events in Phase 5. |
| A56 | 4.5 | Phone verification uses a typed `PhoneVerifier` interface with `none` and `dev` providers; OTP sending is deferred to future scope per PRD Rule 4. | Avoids unconfigured SMS provider costs and respects PRD boundary constraints. |

### Risks and notes (Phase 4)

- Public readers and customer ordering use signed cookies (`src/lib/signed.ts`) to maintain table context across page navigations without exposing internal IDs.
- Stale session background job `/api/jobs/stale-sessions` alerts on prolonged open sessions but intentionally never closes them automatically, leaving session lifecycle to staff in Phase 5.



## Audit of Phases 0 to 9 (2026-10-22) — what was not done properly or was left out

An independent re-check of `dev` against `progress.md` found that several phases were marked done while parts were missing or broken. Each item below gets a fix. When it is fixed, the line under "Fix log (audit)" at the end of this section records how and in which commit. Nothing here was pushed.

### Broken or failing checks

| # | Finding | Evidence |
|---|---|---|
| G1 | `pnpm lint` fails with 152 errors (98 unused variables or imports, 29 module-boundary violations, 14 plain `<a>` links to internal pages, 11 React rule errors, 4 `prefer-const`). The `ci` workflow runs lint, so CI would be red. | `pnpm lint` |
| G2 | Three integration tests fail because the Phase 8 plan limits (1 outlet, 5 team members) now fire in tests written before Phase 8: `setup.test.ts` addOutlet, `invitations.test.ts` wrong-email and expired. | `pnpm test:integration` |
| G3 | Two isolation tests fail: `outlets.addOutlet` (hits the plan limit before the cross-tenant check) and `subscriptions.requestTenantDeletion` (expects `validation_failed`, gets `not_found` or `forbidden`). The Phase 8 notes said the isolation suite was green, so the suite was not re-run in full after Phase 8. | `pnpm test:isolation` |

### Marked done but incomplete

| # | Task | Finding |
|---|---|---|
| G4 | 7.6 | Email jobs, templates and outbox-driven triggers are `[ ]` with no code, yet Phase 7 was marked "Built, exit gate met". |
| G5 | 7.4.2 | "Large-export jobs with expiring links" was ticked because the direct streaming route "handles file naming". There is no job and no expiring link. |
| G6 | 8.3.2 | Webhook helpers exist (`recordWebhookEvent`, signature check) but there is no HTTP route that receives a webhook. |
| G7 | 8.3.1 | The only `BillingProvider` is a mock that accepts the fixed signature `valid_mock_sig`. If it were ever reachable in production, anyone could forge a webhook. |
| G8 | 8.3.3, 8.3.4, 8.5.1 | Dunning, service invoices and usage recording need a re-check against the Tech/PRD text; ticked on thin notes. |
| G8a | 8.5.1 | **Usage is never recorded.** `usage_records` is read by `checkLimit` and `getUsageMeters` but nothing writes it, so the monthly-orders limit can never fire. |
| G8b | 8.3.3 | **No dunning.** There is no schedule that moves `active → past_due → grace → suspended`, and no emails at each step. Only a banner component exists. |
| G8c | 8.3.4 | **No service invoices.** The `subscription_invoices` table exists, but no service creates, numbers or shows an invoice. |
| G8d | 8.4.2, 8.4.3 | **Online customer payments not built.** Only the `PaymentProvider` interface exists. There is no flow that creates a provider order, no webhook that records the payment, no customer or cashier view, and no provider refund path. 8.4.1 (the gateway-account decision) stays blocked, but the flow can be built behind the interface with a test provider. |
| G8e | 8.6.2 | **Data export is JSON only**, returned inline. The spec asks for CSV and JSON in a zip, built by a job and delivered through a signed expiring link. |
| G8f | 8.6.3 | **Deletion is only requested.** Nothing runs after the 30-day grace period to remove data and keep financial records. |
| G8g | 5.5.6 | **The connection banner never changes.** `setConnection` was never called on the kitchen board and the orders inbox, so the offline and reconnecting states never showed. |
| G8h | 6.3 | **Voiding a whole bill had no screen.** The action existed (`voidBillAction`) and the handler was written, but the cashier screen had no button or dialog for it. |
| G9 | 5.5.2, 5.5.3, 5.5.5, 7.6 | Ably, Inngest and Resend are not dependencies. Realtime and jobs run on a null or polling adapter and plain routes. This is acceptable without keys (H.4) but the adapters must exist behind interfaces and be marked "unverified without keys". Only the interface and fallbacks are present. |
| G10 | 2.7.2, 4.7.6 | `is_test` exclusion is wired in the helper; reports and billing totals need a check that every query uses `excludeTestRows()`. |

### Not built

| # | Task | Finding |
|---|---|---|
| G11 | 9.1 to 9.7 | Only the schemas for inventory, expenses and CRM exist. No services, actions, screens, tests or isolation-registry entries. Suppliers and purchase orders (9.2), printers (9.5), third-party integrations (9.6) and multi-language (9.7) have nothing. 9.8 stays future scope. |
| G12 | E2E | No Playwright journeys for Phases 5 to 8 (kitchen, billing, reports and daily close, platform console, subscriptions). |
| G13 | Final F.1 to F.7 | Real-server verification not started. |
| G14 | Docs | `progress.md` log and "Resume notes" say the suites are green after Phase 8. That was wrong. The notes are corrected at the end of this audit. |
| G15 | Security | **Cross-tenant read by the platform role.** The foundational Phase 9 tables (`ingredients`, `stock_locations`, `stock_movements`, `recipes`, `expense_*`, `org_customers`, `customer_consents`, `loyalty_ledgers`) have a `*_platform_read` policy with `USING (true)`. The `kaleva_platform` role could read every restaurant's rows, including customer phones, with no support grant. `PRD_1.6` allows reads only through a live, reasoned, logged grant. Fix: use `platformReadPolicies`, which is scoped to the organisation set after a grant is verified. |
| G16 | Security | **"Append-only" tables are append-only by convention only.** `bill_adjustments`, `refunds`, `bill_corrections`, `stock_movements` and `loyalty_ledgers` use a policy `FOR ALL`, so the runtime role could update or delete rows. `audit_logs`, `menu_change_log` and `order_status_history` already use separate read and insert policies. Fix: an `appendOnlyBranchPolicies` / `appendOnlyTenantPolicies` helper and a catalog test that these tables allow no update or delete. |
| G17 | Bug | `changeSubscriptionPlan` called `getTenantSubscription` (its own transaction) from inside its transaction. On a database with no plan rows the two deadlock on the uncommitted default-plan insert. The Phase 8 tests hid it because an earlier scenario had already seeded the plans. Fixed in the first audit commit. |
| G18 | Tests | Test fixtures built restaurants on the Starter plan (1 outlet, 5 people) but create two outlets directly. Fixtures now take a `plan` option and default to Enterprise; the Phase 8 limit tests ask for Starter. |

### Still needs a human (unchanged)

0.2.2 and 0.2.3 (GitHub rules, Vercel), H.4 keys (Sentry, Resend, Upstash, Ably, Inngest, Blob), H.5 domain, H.6 accountant review, 8.4.1 gateway-account decision (Q8).

### Fix log (audit)


| Fixed | What was done |
|---|---|
| G1 | Lint is clean (0 errors, 0 warnings). Unused imports removed by script. 29 module-boundary violations resolved by decision A57 below. Internal pages now use `next/link`. The hook-order errors in the kitchen board and orders inbox were fixed by deriving lists from props, defining the alert-sound functions before the effects that call them, and passing a ticking `now` to the ticket card instead of calling `Date.now()` while rendering. |
| G2, G3, G18 | `makeTenant(label, { plan })`; fixtures default to Enterprise. The `outlets.addOutlet` negative test now reaches the cross-tenant check. The `requestTenantDeletion` negative test accepts `validation_failed` (the service only ever acts on the caller's own restaurant, so naming another restaurant fails the typed-name check). |
| G17 | `changeSubscriptionPlan` reads the current subscription before opening its transaction. |
| G7 (part) | Not yet. See below. |
| G8g | New hook `useConnectionState` (`src/components/shared/use-connection-state.ts`): "offline" while the browser reports no network, "reconnecting" for 2.5 seconds after it returns. Used by the kitchen board and the orders inbox. |
| G8h | The cashier screen has a "Void bill" button and dialog (reason required, only on a bill with nothing paid). |

### Decisions made while fixing the audit

| # | Task | Decision | Reason |
|---|---|---|---|
| A57 | 0.1.3 | The module-boundary lint rule now allows `@/modules/<name>/schema` imports from anywhere. Everything else still has to go through the module index (or `catalog` / `client`). | `schema.ts` files are side-effect-free table definitions and cross-module joins need them. Re-exporting tables through the index made `subscriptions/service` import the `menu` index, which registers a checklist probe on load, which imports `onboarding`, which loops back. The result was `registerChecklistProbe is not a function` in tests. 29 files already imported schemas directly, so the rule was being ignored. |
