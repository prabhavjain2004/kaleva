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
| Q17 | The owner asked for "Continue with Google" for customers too. Customers have no accounts: they scan, give a name and an unverified phone, and are never recognised across visits (HLD_4.5.3). A customer login would be a new account system with its own cookie, store and privacy rules. Is that wanted, and what should it give a customer (saved orders, loyalty, faster checkout)? | not built; staff only (A72) |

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
| A31b | 3 | Update to A31: the Menu step now joins the wizard, between Taxes and Team. It links to the Menu screen (add items, import, template) and cannot be finished or skipped until a published dish exists; the server checks this. A restaurant that already has a published dish counts the step as done. The guided test order is still not listed. | The menu screens shipped in Phase 3 but the wizard step was never switched on, so new owners finished setup without being sent to the menu. |
| A31c | 3 | Update to A31b: the guided test order is removed from the go-live checklist and from the wizard step list until it is built. It showed "Coming soon" and, being required, kept the "ready to take orders" card from ever appearing. The checklist now has 7 items and a restaurant is ready when every required one is done. The test-order data support (`is_test`) stays. | An item the owner cannot act on should not be on the checklist, and a required item that cannot be completed blocks going live. Easy to add back with the guided test order. |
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
| A39 | 2 | The 'is the menu the same at every outlet' question is **no longer asked** (issue 41). The `menu_sameness` column stays so old rows still read. | The answer was never read by anything. |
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
| G19 | Bug | **Business dates were taken from the server clock.** Orders stamp the outlet's business date (time zone and 04:00 cut-off), but payments, refunds, invoice dates and the "today" default on the billing and reports pages used the UTC calendar date. After midnight in India a payment landed on a different day from its order, so reconciliation and the daily close would disagree. The financial year also used the server's local time zone. Fix: `currentBusinessDate(tx, branchId)` in tenancy, used by payments, refunds and invoices; `getFinancialYear` reads a `YYYY-MM-DD` string. |
| G20 | Bug | **First invoice of a financial year could fail.** `nextInvoiceNumber` selected the sequence row and inserted it when missing. Two payments arriving together at the start of a year both inserted, and one hit the primary key and failed. Fix: insert with `ON CONFLICT DO NOTHING`, then lock and read the row. |
| G21 | Bug | **Two outlets printed the same invoice number.** Numbers were per outlet (`INV/2026-27/00001`) but one GSTIN covers every outlet, so the same number appeared twice in one restaurant. Fix: the outlet code is part of the number (`INV/B1/2026-27/00001`, decision A59) and a unique index on (organisation, invoice number) backs it. |
| G14 | Docs | `progress.md` log and "Resume notes" say the suites are green after Phase 8. That was wrong. The notes are corrected at the end of this audit. |
| G15 | Security | **Cross-tenant read by the platform role.** The foundational Phase 9 tables (`ingredients`, `stock_locations`, `stock_movements`, `recipes`, `expense_*`, `org_customers`, `customer_consents`, `loyalty_ledgers`) have a `*_platform_read` policy with `USING (true)`. The `kaleva_platform` role could read every restaurant's rows, including customer phones, with no support grant. `PRD_1.6` allows reads only through a live, reasoned, logged grant. Fix: use `platformReadPolicies`, which is scoped to the organisation set after a grant is verified. |
| G16 | Security | **New ledgers were not append-only.** `APPEND_ONLY_TABLES` in `src/lib/db/admin.ts` revokes UPDATE and DELETE from the runtime role for audit, billing and history tables, but the Phase 9 ledgers `stock_movements` and `loyalty_ledgers` were not on the list (my first reading said the billing tables were affected too. They are not: they are on the list). Fix: add the new ledgers to the list and test every listed table that exists. |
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
| G4, G9 | `src/lib/email/templates.tsx` (React Email, same wording for the sign-in mails); `src/modules/mail` (job queue with dedupe key, retries with backoff, per-person delivery tracking, unsubscribe for digests); outbox consumers (`src/lib/outbox/consumers.ts`); cron routes. Not Inngest: see A58. Tests: `tests/integration/phase7-email-jobs.test.ts`. |
| G5 | `src/modules/exports`: a report above 5,000 rows is built by a job, kept 24 hours, linked by email, and downloaded only by a signed-in person. `GET /api/jobs/exports`, `GET /api/exports/<token>`. The CSV writer guards against spreadsheet formulas (`src/lib/csv.ts`). |
| G6, G7 | `POST /api/webhooks/billing` verifies the signature first, answers 503 with no secret configured, records each event once, and applies it. The fixed `valid_mock_sig` signature is gone. |
| G8a | Orders are counted from `order.created` events into `usage_records`. A new table cannot start a session more than 10% past the plan limit; open sessions are never stopped (A60). |
| G8b | `runDunning`: `past_due`, `grace`, `suspended` (and `expired` for a trial), an email at each step, a payment lifts a billing suspension but not one set by the platform. |
| G8c | `issueServiceInvoice`: gapless `KSI/<FY>/<seq>`, GST extracted from the charge, one invoice per provider charge. |
| G8d | `src/modules/billing/online.ts`: pay link, verified webhook, sandbox, provider refund. Off in production until a gateway is chosen (A67). |
| G8e | A full data export is a zip of JSON and CSV files built by a job (bills, payments, refunds, orders, menu, tables, guests, expenses). |
| G8f | `executeDueDeletions`: after the 30-day grace, removes people, menu, QR codes, public page and guests; keeps financial records and the audit trail; scrubs guest names and phones. A test fails if any table is not classified. |
| G8h (correction) | The "Void bill" button existed; the dialog and its handler were not connected. They are now. |
| G10 | Checked: reports, billing and exports filter practice orders through `isTest`. The accounting export and sales feed also leave them out. |
| G11 | Phase 9 built: stock (9.1), suppliers and purchasing (9.2), expenses (9.3), guests, loyalty, coupons and feedback (9.4), printing (9.5), integrations (9.6), Hindi (9.7). 9.8 stays future scope. |
| G15 | The foundation tables use `platformReadPolicies` (needs a verified support grant). A catalog test checks no platform policy reads every restaurant with `USING (true)`, except the platform-owned tables on an allow list. |
| G16 | `stock_movements` and `loyalty_ledgers` are on `APPEND_ONLY_TABLES`; a test tries UPDATE and DELETE on every listed table. |
| G19 to G21 | `currentBusinessDate`, a safe first-of-year invoice sequence, an outlet code in the number, and a unique index. Tests in `tests/integration/phase8-completions.test.ts`. |
| G22 | Report exports formula-guard text cells (`=`, `+`, `-`, `@`). |

### Decisions made while fixing the audit

| # | Task | Decision | Reason |
|---|---|---|---|
| A57 | 0.1.3 | The module-boundary lint rule now allows `@/modules/<name>/schema` imports from anywhere. Everything else still has to go through the module index (or `catalog` / `client`). | `schema.ts` files are side-effect-free table definitions and cross-module joins need them. Re-exporting tables through the index made `subscriptions/service` import the `menu` index, which registers a checklist probe on load, which imports `onboarding`, which loops back. The result was `registerChecklistProbe is not a function` in tests. 29 files already imported schemas directly, so the rule was being ignored. |

### More findings and fixes while building

| # | Finding | Fix |
|---|---|---|
| G22 | The reports CSV did not guard against spreadsheet formulas, so a discount reason of `=HYPERLINK(...)` would run on an Admin's computer. | `src/lib/csv.ts` prefixes text that starts with `=`, `+`, `-` or `@` with an apostrophe. |
| G23 | `cancelTenantDeletion` set the restaurant to `active` even if it had been suspended before. | It goes back to `suspended` when the subscription is suspended. |
| G24 | A downgrade to a smaller plan was allowed while the restaurant had more outlets or people than the plan includes. | `changeSubscriptionPlan` refuses with a message naming what to remove first. |
| G25 | The outlet limit counted archived outlets. | It counts active outlets only. |
| G26 | Webhooks and printers would have received events that happened before they were added, when a late sweep dispatched them. | Consumers only deliver events newer than the address or printer. |
| G27 | `getFinancialYear` used the server's local calendar month. | It reads a business date string, with no time zone. |

### Decisions made while building the rest

| # | Task | Decision | Reason |
|---|---|---|---|
| A58 | 7.6.1 | Email jobs are plain functions called from cron routes, not Inngest functions. | There is no Inngest account (H.4). The functions can be wrapped by Inngest unchanged. The webhook, dunning, export and deletion jobs follow the same pattern. |
| A59 | 6.6.2 | Invoice numbers are `INV/B<outlet>/<FY>/<5 digits>` with a unique index on (restaurant, number). | One GSTIN covers every outlet, so two outlets must never print the same number. The exact format still needs the accountant (H.6). |
| A60 | 8.3.3, 8.5.2, 8.3.4 | Dunning: 3 days `past_due`, 7 days `grace`, then suspended (7 days after a trial ends). A new table session is refused at 110% of the plan's monthly orders; open sessions never are. Service invoices carry GST at 18% extracted from the charge. A plan switch without a provider is immediate. | Safest defaults that never strand an open table. All are constants in code and easy to change. The tax treatment is unreviewed (H.6). |
| A61 | 7.4.2, 8.6.2 | Finished exports (up to 25 MB, 24 hours) go to the **private file store** (`S3_PRIVATE_BUCKET`; local disk in development). The row keeps only the key. A deployment with no private store keeps the bytes in the database as before. Downloading needs the signed link, a signed-in requester and the right restaurant. At most 3 exports per restaurant can be waiting at once. | The public store holds menu pictures. Exports hold private data, so they must never get a public address; the app reads the file and checks the person first. |
| A62 | 9.1.1 | Units are a fixed table in code (g, kg, ml, l, pcs). Quantities are kept as whole thousandths. | A units table is more to maintain than a restaurant needs. |
| A63 | 9.3 | A receipt picture can be attached when an expense is saved. It is stored privately (`private_files`, `expense_entries.receipt_asset_id`) and opened only through `/api/expenses/{id}/receipt` by people who can see that outlet's expenses. Unattached uploads are deleted after 7 days. Not offered on a deployment with no private store. `receipt_url` stays unused. | A receipt is private, so it uses the private store (A61). A receipt cannot be added to an expense after it is saved (not built). |
| A64 | 9.7 | A small in-house message catalogue (English, Hindi) instead of next-intl. Only the guest ordering screen and the menu names are translated. The cached public restaurant page, receipts, tickets and orders stay in the original language. | The translated surface is a few dozen sentences. Reading a cookie on the cached restaurant page would stop it being cached. |
| A65 | 9.x | Back-office screens use the permissions that already existed (`inventory.*`, `purchases.manage`, `customers.*`), plus `expenses.view`, `expenses.manage`, `expenses.approve`. Printers use `settings.manage`. Integrations are Admin-only. | No new access concepts beyond expenses. |
| A66 | 9.4.2 | Nothing matches or merges guests by phone. A person attaches a paid bill to a guest, and that is audited. | Phone verification is future scope (9.8). |
| A67 | 8.4 | Online customer payments are built against `OnlinePaymentProvider` with a generic provider. In production the feature stays off until a gateway adapter exists. The sandbox needs `ENABLE_DEV_UI` and sends the same signed webhook a gateway would. | The gateway decision (Q8) is open. |
| A68 | 9.5, 9.6 | A printer or webhook address only handles events created after it was added. | Adding one must not print or send the history. |
| A72 | 2.1, 2.2.3 | The tax questions follow the answer. "Do your menu prices include tax?" is asked only of a restaurant registered for GST. Anyone else is saved as "tax is added at billing", and answering No to GST sets every outlet back to that. A restaurant can turn GST on later in Settings, Billing and tax: it is asked for the legal name and GSTIN (both required), and how its menu prices work for the outlet being viewed. After that the per-outlet Menu prices and tax card owns the price question. Turning GST on adds the standard 5, 12 and 18 per cent rates if there are none. | Owner decision: like other platforms, a restaurant can start without GST and register later. Items keep the tax rate name they were given, so a restaurant that registers still has to give its items a rate, and one that switches to No keeps the rates already on its items. Both are open questions for the owner. |
| A71 | 1.8.2 | Known, left as is: in `next dev`, pages under the strict CSP profile (for example `/app/new`) log a hydration warning about `nonce` on the `<script>` that `next/script` renders for `/theme-init.js`. The server puts the real nonce on it, the browser then hides the value, and the client render has no nonce to compare. The script itself runs correctly, and production builds do not log it. | The only ways to remove it are to read `x-nonce` in the root layout, which makes the landing and restaurant pages dynamic and uncached (breaks A14), or to split the root layout per CSP profile, or to load the theme script after hydration, which flashes the wrong theme. None is worth it for a dev-only message. |
| A70 | 1.1.2 | Email has a third adapter: plain SMTP through nodemailer, aimed at Gmail with an app password (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`). Order of choice: SMTP, then Resend, then the local `.dev-emails` folder. Port 465 uses TLS, any other port uses STARTTLS. Spaces in the app password are removed. | The owner asked for Gmail now. Gmail allows about 500 messages a day and rewrites the From address, so it is a stop-gap until a domain and a provider (H.4, H.5) exist. Unverified until the owner fills in the credentials. |

### Still open after this audit

- **Needs a human:** 0.2.2, 0.2.3, H.4 keys (Sentry, Resend, Upstash, Ably, Inngest, Blob), H.5 domain, H.6 accountant review, 8.4.1 gateway decision. A Pro Vercel plan is needed for the per-minute cron in `vercel.json`.
- **Not built, by decision:** 9.8 phone OTP (future scope); SMS and WhatsApp sending; direct Tally / Zoho connectors; the print bridge program itself (ADR 0002).
- **Unverified without accounts or hardware:** Resend, Ably, Upstash, Sentry, Vercel Blob adapters; thermal printing; a real payment gateway.


## Verification and security review, 2026-10-23

### Handover (Final F.1 to F.7)

| Step | Result |
|---|---|
| F.1 migrations on the main schema | **Not run.** `0013` and `0014` are not purely additive (two check constraints replaced, four column types changed on `0012` tables). The project rule is additive only, so this is the owner's call. Applied from scratch to the per-run schemas in every test run. |
| F.2, F.5 roles, RLS, isolation | Checked on every run as `kaleva_app` in per-run schemas of the same database. Not on the main schema. |
| F.3 build and start | `pnpm build` passes. The production server starts for the E2E run. |
| F.4 journeys | The Playwright journeys pass (desktop and phone). New: `phase5-9-service-day.spec.ts`. |
| F.6 cleanup | Per-run `kt_` schemas are dropped by the runs. Nothing was created in the main schema. |

### Findings from the review and what happened to them

| # | Finding | State |
|---|---|---|
| V1 | A suspended or overdue restaurant could make itself active by choosing a plan. | Fixed, tested. |
| V2 | `webhook_events` (provider payloads for every restaurant) had no row-level security. | Fixed in migration `0015`, tested. |
| V3 | A staff member with only order rights got an error page on Orders. | Fixed (`getOrderConfirmationMode`), in the registry. |
| V4 | `online_payment_attempts` was not classified for tenant deletion. | Fixed: kept as a financial record. |
| V5 | The Activity page scrolled sideways on a phone. | Fixed. |
| V6 | The production build failed (client component reached a server module). | Fixed. |
| V7 | Integration tests that depended on the time of day. | Fixed. |
| V8 | Choosing a plan activates it without payment when no provider exists. | Open, GitHub issue. |
| V9 | The rate limiter fails open and uses per-process memory without Upstash. | Open, GitHub issue. |
| V10 | The app role can update any column of its own organisation row, including `status`. | Open, GitHub issue. |
| V11 | The Billing page creates a bill on a GET. | Open, GitHub issue. |
| V12 | Tailwind palette colours instead of tokens in three staff screens. | Open, GitHub issue. |
| V13 | The settled-table screen, the public restaurant page and receipts are not in Hindi. | Open, GitHub issue. |
| V14 | An invoice number like `INV/B1/2026-27/00001` has 20 characters; GST rule 46, as understood, allows 16. | Open, needs the accountant (H.6), GitHub issue. |

### Decisions made

| # | Decision | Reason |
|---|---|---|
| A69 | The owner explicitly asked for the work to be pushed to `dev` and for issues to be filed on GitHub. Only `dev` is pushed, without force. | One-off permission that overrides rule 3 for this run. |
| A70 | E2E journeys sign up from a made-up client address (`x-forwarded-for`), which the server trusts only when no platform header exists. | Sign-up is limited to ten an hour per address. A long run is one laptop talking to one server. |
| A71 | `getOrderConfirmationMode` needs an order permission, or Settings view, and returns one boolean. | The inbox does not need the right to see every setting. |
| A72 | "Continue with Google" is built for restaurant staff only, on the sign-in and sign-up pages. It shows only when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are both set. Requested by the owner on 2026-10-24. | Staff are the only people with accounts (Tech_1.1.1). |
| A73 | **Superseded by A88.** Google account linking is **off**. A Google sign-in for an address that already has a Kaleva account is refused with "That email already has a Kaleva account. Sign in with your email and password instead." | Someone could register an address with a password of their own before the real owner arrives. Linking would let Google mark the address verified while that password still works. Easy to reverse (`accountLinking` in `src/modules/identity/auth.ts`) once there is a safe merge flow, for example "sign in with your password once, then link Google". |
| A74 | A Google account is created already verified, because Google confirms the address. The person is not asked for a password. | Google reports `email_verified`; the staff session still requires a verified address. |
| A75 | The Google "G" on the button is a single-colour glyph that follows the text colour. | Components may not contain raw hex colours. Google's own multi-colour button style would need brand colours; switch to it only if the owner wants the official look. |
| A76 | 3.5.5 | Menu photo import: the browser shrinks photos and draws PDF pages (up to 10 pages) into JPEGs of at most 1600 px; each page is sent on its own to `POST /api/menu/extract`, which asks one vision model on OpenRouter to transcribe it. The model's reply is untrusted: it is parsed leniently, cleaned and bounded, and only ever becomes rows of the ordinary menu file. | The owner reviews and edits every dish, and the result goes through the existing all-or-nothing import (`checkImportAction`, `applyImportAction`). No new write path, so tenant isolation, audit and "nothing is published by an import" are unchanged. |
| A77 | 3.5.5 | The first model was `nvidia/nemotron-3.5-super-vl:free`, chosen by the owner (the list in A81 replaced it). `OPENROUTER_MODEL` can hold a comma-separated list; they are tried in order, at most three. `OPENROUTER_API_KEY` switches the feature on; without it the screen says so. | Free models are rate limited and come and go, so the name is configuration. A busy or unreadable answer moves to the next model, a refused key stops at once. |
| A78 | 3.5.5 | Limits: 12 pages a minute per person and 60 pages a day per restaurant (about five uploads of ten pages), 3 MB per page after shrinking. Original files are never stored; the page is read in memory and dropped. | Keeps a free quota from being used up by one restaurant, and avoids holding menu photos in the public file store (A61). |
| A79 | 3.5.5 | When a menu does not print a veg mark, the model guesses from the dish name and the review flags it. The import stays off until the owner has looked (changed the mark or pressed "They all look right"). Tax rate and kitchen counter are chosen once for all dishes in the review (needed only with several tax rates or counters); otherwise the importer's defaults apply. | A wrong veg mark is the most costly misread on a menu, so it is never accepted silently. Both choices can be changed per dish in the builder afterwards. |
| A80 | 3.5.5 | The Menu screen and the setup menu step offer one way in: photos or a PDF. Adding dishes by hand sits behind "I want to add my menu manually". The spreadsheet import and the template are no longer linked from the screens (the pages and the export remain). | Owner decision: one clear path for a new restaurant. Easy to bring back by adding the links again. |
| A81 | 3.5.5 | The default model list is `openrouter/free` first, then `google/gemma-4-26b-a4b-it:free`, `google/gemma-4-31b-it:free` and `nvidia/nemotron-3.5-super-vl:free` (chosen by the owner; all four checked to be free and to accept images on 2026-10-25, and `openrouter/free` read a 39-dish page correctly). At most four are tried. A model that answers 5xx or drops the connection gets one more go before the next is tried. A 502 from the Nvidia provider was seen once in about four calls during testing; a retry succeeded. Reading a full page took 20 to 80 seconds, so the route allows up to 300 seconds. | Free providers are intermittent. `OPENROUTER_MODEL` (comma-separated) overrides the list, so it must be empty or removed for the defaults to apply. |
| A82 | 3.5, 3.5.5 | An import (photos or PDF, and the spreadsheet) now publishes the new dishes it creates, so a restaurant does not have to open every dish after importing. It needs the publish permission as well as the menu permission; without it the dishes are added as drafts. A new dish with a size priced at zero stays a draft (the same rule as publishing by hand) and the result says how many. A dish that already exists keeps its published or hidden state. This replaces the draft-first rule for imports in A43 and `Tech_3.4.1`; adding a dish by hand still starts as a draft. | Owner decision after trying the photo import: publishing 58 dishes one by one was not acceptable. Category and dish publish buttons on the menu list, and a "Publish all" banner, are planned next (not built). |
| A83 | Special hours and an "Open now" switch (requested by the owner on 2026-10-25). Order of priority for "can guests order": the Open now switch, then special hours for that date, then the weekly hours. A special date replaces the weekly hours for that date only; a late finish runs into the next morning like weekly hours do. | A festive night or a busy weekend needed a way to open late without editing the weekly hours and remembering to change them back. |
| A84 | The Open now switch stays on until someone switches it off. It has no timer, and the dashboard and Settings both show it as "On" with the time it was turned on. | Matches the owner's request ("if it is turned on at any time it takes top priority"). Risk: a forgotten switch keeps ordering open round the clock. Easy to reverse: an automatic switch-off at the end of the business day would be one column and one check in `isBranchOpen`. Open question for the owner. |
| A85 | The Open now switch does not beat "Accept new orders from guests". An outlet paused there stays paused, and guests see "off", not "closed". | That switch is a deliberate pause (kitchen overloaded, staff short) and is Admin-only. The new switch only answers "is it inside opening hours". |
| A86 | New permission `settings.hours` ("Change opening hours") covers special hours and the Open now switch and nothing else. Admins have it. It is in the Branch Manager starter template. Cashier, Waiter and Kitchen / Station do not have it. Anyone with `settings.manage` can also use both. | The owner wants Admins and managers to use it and staff not to. Templates are copies, so a restaurant that already has a Branch Manager access level must tick "Change opening hours" on it (Team, Access levels). |
| A87 | Special dates can be set for today or later only, at most 200 per outlet, with a note of up to 80 characters. Past dates stay in the table and are ignored. Special hours are not copied when adding another outlet, and the public page still lists only the weekly hours (it does say open or closed correctly). | Keeps the first version small. Showing upcoming special dates on the public page is a follow-up. |
| A88 | Staff Google sign-in now links to an existing account when that account's email is already verified (`requireLocalEmailVerified`). An unverified password account is still never linked. | The owner asked that an invited person can use Google. A password account that completed email verification proves the same address Google does, so linking it cannot let a pre-registered password outlive the real owner. Replaces A73. Reverse in `src/modules/identity/auth.ts`. |
| A89 | Signing in (Google or password) accepts every invitation waiting for the verified address, without opening the emailed link. The link still works. A staff session only exists for a verified address, and the address is read from that account, never from a request. A new database policy `invitations_by_email` lets the server find those rows. One failing invitation never blocks the sign-in. | Requested by the owner: if that email is invited, just let them in with Google. Migration 0017. |
| A90 | Customers sign in with **Google only** before their first order at a table (browsing and the cart never ask). It is a separate realm: its own Better Auth instance at `/api/customer-auth`, its own cookie (`kaleva_customer`) and its own tables (`customer_*`). A staff cookie is never read as a customer and the other way round. | Requested by the owner: scan, menu, order, Google, mobile number, order. |
| A91 | After Google the name comes from the account and only the mobile number is asked. The number stays **unverified**: no code is sent (phone OTP is future scope, `PRD_9.8`). The `PhoneVerifier` interface is unchanged and can be switched on later. | The owner's flow mentions an OTP "as of now unverified"; CLAUDE.md forbids building OTP. Reverse: switch the verifier on when 9.8 is built. |
| A92 | A customer's number is remembered, encrypted, on their Google account (`customer_users.phone_encrypted`) so the next visit only needs the Google tap. It is never used to recognise people by phone (`HLD_4.5.3` still holds); recognition is by the Google account. | Asking for the same number at every table would put people off. Reverse by dropping the column write in `placeOrder`. |
| A93 | If `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are not set, ordering falls back to the typed name and number, so a missing setting does not stop a restaurant taking orders. Production should always have both set. | Fail-open here is deliberate and visible in one place (`customerSignInEnabled`). Reverse: return an error instead when the values are missing. |
| A94 | The Google client needs a second authorised redirect URI per environment: `<APP_URL>/api/customer-auth/callback/google`, next to the staff one. | The customer realm has its own callback so the two realms never share a handler. Needs a human in Google Cloud Console. |
| A95 | Every Vercel Cron schedule was removed from `vercel.json` (2026-10-25). The seven job routes under `src/app/api/jobs/` and `authorisedCron` are untouched, so nothing runs on a timer now: outbox sweeping, webhooks, email, exports, stale-session alerts, media cleanup and the daily subscription run (dunning, tenant removal) only happen if someone calls a route by hand with `Authorization: Bearer <CRON_SECRET>`. | Prabhav said to remove them from the Vercel file and keep the code, to be used later if needed. To bring them back, restore the `crons` array in `vercel.json` (schedules: media-cleanup `0 21 * * *`, stale-sessions `*/15 * * * *`, outbox-sweeper `* * * * *`, email `*/5 * * * *`, exports `*/5 * * * *`, webhooks `*/2 * * * *`, daily `30 21 * * *`; git history has the file). Risk until then: queued email, webhooks and exports are not sent, and subscriptions are not billed or cleaned up automatically. |
| A96 | File storage can now be a public S3-compatible bucket (a Neon bucket, `kaleva-images`). It is used when `AWS_ENDPOINT_URL_S3`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and `S3_BUCKET` are all set, and it wins over Vercel Blob. Picture addresses are `{endpoint}/{bucket}/{key}` unless `S3_PUBLIC_URL_BASE` says otherwise. On Vercel with no storage configured, an upload now fails with a clear logged reason instead of a disk write error. | Vercel's disk is read-only and no Blob token was set, so every logo, cover and dish upload failed. The bucket must be public: the saved address is what guests load. The keys live only in Vercel and `.env.local`. |

## Staff "New order" (table, walk-up, takeaway)

Built on `dev`. Staff with `orders.create` (owner, admins, Branch Manager, Waiter, and now Cashier; not Kitchen) get a **New order** button on the Overview, the Orders page and each table card. The screen is `/app/orders/new`.

Decisions taken (all easy to reverse):
- Walk-up and takeaway orders belong to a hidden per-outlet row in `tables` (`kind = walk_up | takeaway`, no QR, never listed as a table). Each gets its own session (`table_sessions.solo = true`), so strangers never share a bill. They show on the Tables board and the Billing desk as their own cards.
- A table order joins the table's open session, so it is on the same bill as the guests' own orders. If the bill was asked for, staff must unlock ordering first.
- Staff orders start `confirmed` (staff are the confirmation) and go straight to the kitchen.
- Opening hours and the "accept orders from phones" switch do not block staff orders. Dish schedules and sold-out dishes still do.
- A guest with no phone number is stored with an empty encrypted phone and the hash `none`, the same markers used when personal data is erased. No schema change to `session_participants`.
- Migration `0019_staff_orders` also grants `orders.create` to existing Cashier access levels.
- Token numbers, the Counter QR and the Ready/Collected board were built afterwards. See "Counter service" below.

## Hidden screens (2026-10-25)

Prabhav asked to **hide, not delete**, these from every dashboard. Only the UI is hidden. Services, tables, migrations, server actions and tests are all still in the repository.

| # | Decision | Why and how to reverse |
|---|---|---|
| A97 | Hidden: the whole **Back office** group (Stock, Purchases, Expenses, Guests), Settings **Plan & subscription**, **Printers** and **Integrations**, and the printing screens that go with printers (the "Send to printer" button on the bill, `/app/print/*`, the print bridge routes `/api/print/*`). The list is `HIDDEN_PATH_PREFIXES` in `src/lib/hidden-features.ts`. `src/proxy.ts` answers 404 for those addresses, so typing the address does not work either. The four Back office items are out of `NAV` and `SHIPPED_ROUTES` in `modules/access/evaluate.ts`, so no role sees them. The three Settings items are out of `settings/layout.tsx`. The plan warning banner is no longer shown in the staff shell. | To bring one back: delete its prefix from `HIDDEN_PATH_PREFIXES`, add its item back to `NAV` and `SHIPPED_ROUTES` or to the Settings list, and restore the banner or button if needed. Git history has the old lines. |
| A98 | **Not hidden, still on:** limits and billing rules run on the server as before (plan limits, suspension, the daily subscription run). Only the screens are gone, so an owner cannot change plan from the app. Browser "Print receipt" and "Print QR codes" stay: they use the browser, not a printer setup. | Said plainly so nobody thinks the plan checks were removed. |
| A99 | Emails about the plan used to link to `/app/settings/subscription`. They now link to `/app` with the label "Open Kaleva", because the old page answers 404. | Reverse together with A97. |
| A100 | "Printer integration" was read as both **Printers** and **Integrations** (API keys and web addresses), since both sit next to each other in Settings. Both are hidden. | If only Printers was meant, remove `/app/settings/integrations` from the list and put its link back in `settings/layout.tsx`. |

## Counter service (2026-10-27)

Built on `dev` from [counter-service.md](./counter-service.md). The screens are `/app/counter` (the board) and the Counter QR at `/t/<token>`. Decisions taken while building, all easy to reverse:

| # | Decision | Why and how to reverse |
|---|---|---|
| A101 | The Counter QR is a normal QR credential on the hidden `walk_up` service point, not a new table kind. Scanning it resolves to `kind = walk_up`, and `placeOrder` treats that as the counter. | The walk-up point already had solo sessions and billing cards. A new kind would have meant a second path through menus, tickets and bills. Reverse by revoking the credential. |
| A102 | `organizations.service_style` (`table`, `counter`, `both`; empty means `table`) is asked on the About step and editable in Settings. Choosing counter or both creates the Counter QR for the outlet (setup) or for every outlet (Settings). The Counter item in the menu shows only for counter or both. | One answer per restaurant, like the other onboarding answers. Per-outlet styles can come later. |
| A103 | Tokens are 1 to 999, counting up each business day from 1 and wrapping to 1 after 999, skipping any token still held by an order that is not yet handed over. They are a separate column (`orders.token_number`) from `order_number`, and a partial unique index (`orders_token_active_uq`) enforces that no two held orders share one. Staff orders for walk-up **and takeaway** get a token too. The kitchen ticket shows the token as its number for those orders. | The unique index on `order_number` would break on a wrap. Takeaway guests are called out the same way as walk-ups. |
| A104 | A Counter QR order skips confirmation: it starts `confirmed` and goes straight to the kitchen and the board, whatever the outlet's "confirm orders" switch says. | counter-service.md D6. The optional "staff accept first" step stays cut. |
| A105 | **Collected** moves the order to served, then collects the whole bill in one payment, with method `other` and the reference "Collected at the counter". That closes the session as paid, settles the order and gives the gapless invoice number, exactly like a payment at the billing desk. An order of zero rupees closes the session as `no_billable_orders` instead. | counter-service.md D7. The counter does not ask cash or UPI, so payment-method reports show these as "other". If the owner wants the split later, add an optional method to the Collected tap. |
| A106 | **Ready** marks every open kitchen ticket of the order ready, then the order ready. Anyone with `orders.create`, `tickets.update` or `payments.record` may use it. **Collected** needs `orders.create` or `payments.record`, so kitchen-only staff can make food ready but not take money. | Kitchen staff should not close a bill. |
| A107 | A guest at the counter keeps to one order at a time: the same Google account, the same phone number or the same device (participant cookie) cannot place another while one is being made or waiting to be collected. | counter-service.md D10, the guard against orders placed from far away without prepayment. It is not a defence against someone with a second phone and account. |
| A108 | Phone is optional at the counter. With Google sign-in the name comes from the account and no number is asked (a remembered one is used). Without Google the sheet asks for a name only. A guest with no number is stored with the same empty markers staff orders use (`phone_encrypted = ''`, `phone_hash = 'none'`). | counter-service.md D9. No schema change to `session_participants`. |
| A109 | After **Collected**, the guest's page shows the thank-you screen with "Order again" for 12 hours, the same as a settled table. | Reuses the existing behaviour. A returning guest taps once more to order. |
| A110 | The "Floor View" card for a walk-up or takeaway order reads "Walk-up token 12" instead of "Walk-up #012". | The token is what staff call out. |

Not built (see counter-service.md "Not in this scope"): Track my token, a Ready board display, UPI pay-now, web push, personal order QRs, an unpaid report, sound alerts. The integration test `tests/integration/counter-service.test.ts` clears `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` for itself, because the typed-name path is what it covers. Other order tests that use the typed form need Google switched off in the environment too.

## Billing money fixes (2026-10-27)

Fixes for GitHub issues #31 to #34 and #38. Decisions taken while fixing, all easy to reverse:

| # | Decision | Why and how to reverse |
|---|---|---|
| A111 | A table visit is priced under the tax mode and service charge of its **first order**. A later order at the same open table, and the bill, use those terms even if an Admin has changed the settings since. The next visit gets the new terms. Editing an order before confirming it also keeps the order's own terms. Issue #33. | The bill used the live settings while each order had saved a snapshot, so the two could disagree. One set of terms per visit keeps the bill equal to what the guests were shown. A session that mixed terms before this change is billed on its first order's terms. To reverse, price new orders from the live settings again and read them in `recalculateBillTx`. |
| A112 | A payment is **worked out again when it is recorded**: the bill is recalculated inside the payment, and the table's session is locked until the payment ends. The first part-payment moves an open table to "bill requested", so phones stop adding orders. Staff can open it again from the Tables screen ("Unlock ordering"), and the next payment brings any new order onto the bill. A new order takes a shared lock on the session and is refused if the table is no longer open. Issue #32. | The cashier used to pay the total that was on the screen when the bill was opened, and only the guest tapping "request bill" stopped new orders. If you would rather keep phones ordering during a part-payment, remove the lock in `recordPaymentTx`, but then every new order must be added to the bill (see A113). |
| A113 | A bill that already has a payment still **takes in an order that was left off it**. The amount due goes up, what was paid stays paid, and discounts, comps and voids already on the bill are kept. It happens when the bill is opened and again when a payment is recorded, and it writes the audit entry "Orders placed after a payment were added to the bill". Closing a table settles only the orders that are on its bill, and refuses to close if one is missing. Issue #31. | Every order at the table is charged. The bill stays frozen against edits (no new discount after a payment); only an order missing from it is added. To reverse, leave frozen bills alone and block new orders for good after the first payment, but then a table that wants dessert needs a second bill. |
| A114 | A receipt (the guest's page and the printed bill) now shows the **legal name**, the **GSTIN** (only when the restaurant says it is GST registered) and the **outlet address**, all from what the owner already entered. GST is **shown** as half CGST and half SGST, because a restaurant sells inside one state; the bill's total tax does not change, and an odd paisa goes to CGST. Any tax that is not GST keeps its own name. There is still **one GSTIN per restaurant**; one per outlet or legal entity, HSN or SAC codes and IGST are not built. Issue #34. | The details were collected in setup and never printed, so the invoice was not a tax invoice. **Unreviewed by the accountant (H.6, HLD_6.1.3).** Follow-up issue for per-outlet GSTIN and the review. To reverse the split, show `bill.taxBreakup` as before in `customer-receipt.tsx` and drop `taxLines` in `printReceipt`. |
| A115 | An order that **nobody confirms** is **declined automatically** once it has waited **twice the outlet's alert time** (the inbox shows Late at one times). The guest sees "Nobody could confirm your order in time, so it was not sent to the kitchen..." as the restaurant's message. It is not auto-confirmed, because food could be made with nobody watching, and a waiting order otherwise blocks paying and closing the table. The job is `/api/jobs/order-timeouts` (`declineExpiredOrders`), safe to repeat. **Nothing calls it on a timer** while the cron schedules stay removed (A95): add it back to `vercel.json` as `* * * * *` or call it by hand with the CRON_SECRET. Issue #57. | Issue asked for a decision between auto-confirm, auto-decline and an alert. Decline is the safest and the easiest to reverse. The factor of two (ORDER_TIMEOUT_FACTOR) gives staff time after the Late flag. |
| A116 | With automatic confirmation on, staff can **decline a confirmed order with a reason the guest sees**, as long as the kitchen has not started any of its tickets (a queued or accepted ticket is fine). The tickets are cancelled, stock is given back, and the order becomes `rejected`. After the kitchen starts it, only cancelling (with `orders.cancel` or `voids.issue`) is possible. Declining needs `orders.confirm`, the same as declining a waiting order. The kitchen board's cancel box has a "Decline and tell guest" button for it. Issue #39. | Cancel reasons are internal (for example "Customer walked out") and are not shown to the guest, so cancelling alone does not give the guest a message. A short window until the kitchen starts matches when a cancel is cheap. |

## Opening a bill and online payment (2026-10-31)

Fixes for GitHub issues #12, #54, #60 and #61 (milestone "PR 2: Opening a bill and online payment"). Decisions taken while fixing, all easy to reverse:

| # | Decision | Why and how to reverse |
|---|---|---|
| A117 | Viewing a table on the Billing page **writes nothing**. With no bill it shows a preview worked out from the open orders and an "Open bill" button; with a bill it shows the stored bill and, if the orders have changed since, an "Update bill" notice. Opening or updating a bill is the explicit `billing.openBillAction`. | Issue #12. The totals on screen can now be a little behind until the cashier presses the button, but taking a payment still works the bill out again first (A112). To go back, call `getOrCreateBillForSession` from the page. |
| A118 | A bill cannot be **opened or paid for a closed table**. A bill that already exists is still shown. There is no reopen-table action yet, so a table closed by mistake cannot be billed until one is built. | Issue #60: paying a closed table overwrote the real close reason. A payment key already used on another bill is refused (`conflict`). A payment recorded by the system has no `recorded_by_id` (the column is now nullable), not the organisation id. |
| A119 | A pay link carries the bill total it was made for and is signed with `PAYLINK_SIGNING_SECRET`, not the data-encryption key. A bill that changed since (or an order still waiting for confirmation) makes the link unusable, and the cashier makes a new one. Creating a link and starting a payment first bring the bill up to date. The link has no one-time part: anyone holding it can start an attempt for 30 minutes. | Issues #54 and #61. Rotating `PAYLINK_SIGNING_SECRET` ends every open link, nothing else. A one-time part needs a stored token; add it if links are shared beyond the table. |
| A120 | A payment the gateway captured but the bill cannot take (an order is waiting, the bill changed, the amount differs) becomes an attempt with status `refund_needed`. It writes the audit line `online_payment.refund_needed`, emits an outbox event that emails the restaurant's Admins (critical, not unsubscribable) and shows a red banner on the bill. The gateway event is still marked processed. | Issue #54. There is no staff inbox for non-order alerts, so the email and the banner are the alert. Marking the refund as done at the gateway is not built; the attempt stays `refund_needed`. Migration 0021 adds the status. |

## Refunds and loyalty (2026-10-31)

Fixes for GitHub issues #50 and #53 (milestone "PR 3: Refunds and loyalty"). Decisions taken while fixing, all easy to reverse:

| # | Decision | Why and how to reverse |
|---|---|---|
| A121 | Every refund is tied to a payment (a tender). Name one and the refund may not exceed what is left on it after earlier refunds. Name none and the amount is taken from the bill's payments, latest first, with one refund row per tender. | The cash drawer and the gateway must know which money went back (issue #50). The refund dialog does not ask for a tender, so allocation keeps it working. Refunds made before this change may have no payment; they stay as they are and still count against the bill's total. |
| A122 | A bill that was paid **stays `paid`** after a refund and its amount due **stays zero**. What was given back is `refunded_paise`, shown as a "Part refunded" or "Refunded" badge. No `refunded` bill status was added. | Receipts, the guest's tracking page, exports, reports and the guest link all key off `paid`; a new status would need a migration and a change in each. The money given back is already in `refunded_paise`. A guest who was refunded does not owe it back. |
| A123 | Loyalty points and spend are counted on **what the guest kept**: the bill total less refunds. Tax and service charge still count, as before. | The issue asks whether tax and service charge should count. Changing it changes every guest's points, so it is left as a product decision for the owner. To change it, use the bill's subtotal less discounts in `linkBillToCustomer`. |
| A124 | A refund emits `bill.refunded`; the CRM listens (`registerCrmConsumer`, called with the other consumers) and takes points and spend back as a negative ledger row with the reason `refund_reversed`, in proportion to the refund. A bill refunded in full also takes back the visit. The balance never goes below zero: if the guest already used the points, only what is left is taken. | Events go through the outbox, and billing cannot import the CRM without a module cycle (A57). The reversal is not instant: it happens when the outbox is next dispatched. It is safe to run twice. Migration 0021 adds the `refund_reversed` reason. |

## Reports and daily close (issues #47, #48, #49, #51)

| # | Decision | Why and how to reverse |
|---|---|---|
| A125 | **Sales are paid bills, placed on the business date they were paid in full** (the bill's invoice date). Money is counted on its own business date: a payment on its payment's date, a refund on the day it is paid out, whichever day the payment was taken. Reports, the daily close and the payment-method report all use the outlet's time zone and day cut-off, never the UTC day. Bills that are open or part paid are shown on their own ("open bills, still to collect") and are not sales. The Today, Yesterday, Last 7 Days and This Month buttons use the outlet's today. Issue #47. | Bills were picked by `createdAt` in UTC and open bills counted as sales. Using the invoice date needs no new column. A paid bill always has one (a practice bill takes none and is left out anyway). A cash refund that is bigger than the day's cash takings gives a **negative expected cash**, because the drawer really paid it out; it is not clamped to zero. A refund with no payment attached is not taken off cash (the tender is unknown). |
| A126 | **A closed business day is locked.** Staff cannot record a payment or a refund on it; they are told to ask an Administrator to reopen it. A payment a gateway has **already taken** (a verified online payment) cannot be refused, so it is recorded on the **next open business day** and the audit entry says which day it moved from. **A day cannot be closed while a real table still has an order nobody has paid for** (including one waiting for confirmation); an empty open table, or a practice order, does not stop it. The date to close must be a real date, not in the future. Closing and recording money take one lock per outlet and day, so a payment cannot slip in while the close is being written. Issue #48. | The close signed off a cash count that later payments could change. The other option was to roll late payments onto the next day with a note for everyone; refusing is the safer default and an Administrator can reopen. The wait for settlement stops "the guest is still eating at close" from being left to land after the books are signed. To reverse, remove `resolveOpenBusinessDate` from `recordPaymentTx` and `issueRefund`, and the unsettled-orders check in `closeDay`. |
| A127 | **A practice order's bill is practice too.** The bill, its lines, adjustments, splits, payments and refunds copy `is_test` from the table session. Paying a practice bill takes **no invoice number** (its invoice number stays empty), so the real series has no gap and no fake invoice. Reports, the daily close, the billing reconciliation and the open-tables count all leave practice rows out. Issue #49. | `excludeTestRows` existed but no query used it. Bills made for practice orders **before this change** were saved as real and are not corrected (practice orders come from onboarding, before a restaurant opens). To correct them, set `bills.is_test` from `table_sessions.is_test` in a migration. |
| A128 | **A taxable service charge is taxed in tax-inclusive mode too, and the tax is added on top of the price**, the same way the cart already does it (`priceCart`) and as A44 says. The charge is shared across the lines by what each cost, and each share is taxed at its own line's rate. **Net sales** is the price without tax, `total - round-off - service charge - tax`, in both modes. Issue #51. | The bill left the tax on a taxable service charge out in inclusive mode, so tax was understated and the bill was lower than the cart total the guest was shown. Net sales used to be `subtotal - discount`, which in inclusive mode still had the GST in it. **Still unreviewed by the accountant (H.6).** To extract the tax from the charge instead of adding it, change the inclusive branch of `calculateBill` and `priceCart` together so the two stay equal. |
| A129 | Invoice numbers are now `<outlet code>/<yy-yy>/<5 digits>`, for example `B1/26-27/00001` (14 characters), so they fit the 16 characters rule 46 allows as understood (letters, numbers, `/` and `-`). The outlet code (`branches.invoice_code`) is **stored when the outlet is created** (one more than the highest the restaurant has used) and never worked out again, so archiving or reordering outlets cannot give one outlet another's code. Existing outlets were given the codes they already printed (oldest first). Invoices already issued keep their old `INV/B1/2026-27/00001` numbers. Supersedes the format in A59. **Still needs the accountant (H.6)**: the format, and whether a 16 character limit applies at all (issues #16, #62). | Chosen from the example in issue #62. Reversible: change `formatInvoiceNumber` in `src/modules/billing/invoice.ts`; the stored code does not change. |
| A130 | The Hindi language now also covers the **table-settled thank-you screen**, the **customer receipt** (labels, not dish names) and the feedback form on it, and the **public restaurant page**. The receipt reads the language cookie on the server. The public page is cached, so it stays English on the server and its text switches in the browser from the same cookie (`Tr` in `locale-context.tsx`); a Hindi guest may see English for a moment first. Messages that come from the server (for example the feedback thank-you) are still English. Issue #14. | Putting the language into the cache key would multiply the cached pages; a client-side switch keeps one. |

## Table close and order cancellation (issues #55, #56)

| # | Decision | Why and how to reverse |
|---|---|---|
| A131 | **Closing a table by hand settles everything on it.** An order still waiting for confirmation is **declined** with the reason "Table closed: ...". An order that is confirmed, being cooked or ready but **not served** is **cancelled** with its kitchen tickets (food already cooking or ready counts as waste). An order that was **served** stays, and what is unpaid on it is written off (A132). Closing needs the "close tables" permission only; it does not also need the void permission that cancelling a cooking order normally needs, because closing the table is the decision. Issue #55. | Before, the table was marked closed and its orders stayed live: they could still be confirmed and cooked, and the bill stayed open. Declining a waiting order is safe because nothing was cooked or paid. The other choice was to refuse to close while an order is waiting, which makes staff decline each one by hand on a table whose guests have already left. To reverse, drop the loop over `sessionOrders` in `manualCloseTableSession`. |
| A132 | **A write-off is a bill state of its own, not a discount.** The unpaid part of a served bill is saved on the bill (`written_off_paise`, `written_off_reason`). The bill becomes **paid**, takes its **invoice number** (the food was served, so the sale and its GST happened) and so counts in sales, with the loss shown separately in the daily close, the overview and the day's snapshot ("Written off"). `paid + written off` is the bill total. A bill with nothing to charge and nothing paid is voided instead. If cancelling orders leaves the guest having paid **more** than the bill, the bill is settled and the amount to give back is shown to staff and kept in the audit entry; no refund is made for them. A closed business day takes no write-off, as it takes no payment (A126). A practice table writes off like a real one but is left out of every report and takes no invoice number (A127). Issue #55. | The unpaid amount used to be saved only on the table session and never reached a report. A discount would have hidden a loss inside sales and been limited by discount permissions. To reverse, change `writeOffBillTx` (the migration `0024_table_write_off` adds the columns). Whether the accountant wants an invoice for a walk-out is **not reviewed (H.6)**. |
| A133 | **An order cannot be confirmed on a closed table.** Every way of confirming goes through `transitionOrder`, which now refuses with "This table is closed, so its orders can no longer be confirmed." "Confirm all" and "turn order confirmation off" **decline** any order found waiting on a closed table (left over from before this change) instead of failing, so one stuck order cannot block the rest. Issue #55. | Closing the table now declines what is waiting, so this should only meet old rows. To reverse, remove the check in `transitionOrder`. |
| A134 | **An order that is on a bill with a payment cannot be cancelled.** `cancelOrder` refuses with "This order is already on a bill that has a payment, so it cannot be cancelled". The bill is frozen once money is taken (no discounts, comps or voids either), so letting the order go would leave the guest charged for food that was cancelled. An order that is not on the bill yet (for example one waiting for confirmation) can still be cancelled. On a bill nobody has paid, the cancelled order now comes off the bill at once. Locks are taken in the order bill, session, order everywhere, so cancelling, closing and paying cannot wait on each other. Issue #56. | Refusing is the safe default and matches how the rest of the frozen bill behaves. The other choice is to allow it and raise a refund line for the difference; that needs a place to record refund tasks and is left for later. **Not covered:** a kitchen ticket cancelled on its own (`transitionTicket` to cancelled), which cancels the order when it was the last ticket, does not check the bill. To reverse the refusal, remove the `bill?.frozenAt` check in `cancelOrder`. |
| A135 | The **Business view** (`/app/business`, "All outlets") shows today's sales, bills, average bill, open or closed, late orders and what needs a look for every outlet the person holds `reports.view` for. It only reads, and its numbers come from the same report services as the Reports screen. In a restaurant with several outlets it is the first screen for an Admin. **Superseded by A140:** the page is now the Stakeholder overview, and a non-Admin needs the `business.view` permission, not just `reports.view`. The thresholds (discounts and comps of 15% or more of sales, 3 or more voids) are constants in `reports/business.ts`. | Issue 36. A chain owner should not have to switch outlet by outlet. The thresholds are a first guess, easy to change. |
| A136 | Two new starter access levels: **Area Manager** (looks over several outlets, runs none) and **Owner (view only)** (reports, no confirm or kitchen). They are copied into new restaurants; an existing restaurant adds them from the template list on the Access levels screen. | Issue 36. |
| A137 | The kind of place now picks the **starting** answer to "How do your guests get their order?" (quick-service: counter, café: both, others: tables). A saved answer is never changed. | Issue 41. Makes the venue question do something. |
| A138 | A Super Admin chooses the AI provider for menu reading (OpenRouter or Google Gemini) on the platform console, **System config**. It is stored in `platform_settings`, read on every request so a switch applies app-wide at once, and each change is audited. Before anyone chooses, OpenRouter is used if it has a key, otherwise Gemini. A provider with no key cannot be chosen. Gemini models default to Google's `gemini-flash-latest` then `gemini-flash-lite-latest` aliases (overridable with `GEMINI_MODEL`) so a retired model name cannot break reading. | Owner request. Keys stay in the environment; only the choice is data. Safest defaults picked where the request was silent. |
| A139 | The Super Admin console grew from a restaurant list into seven pages (UX_8.1.4): an overview with revenue and attention lists, a searchable restaurant list and restaurant pages with plan and trial tools, an activity log, admin management and system config with an announcement banner. Plan changes and trial extensions need a written reason of at least 10 characters and are audited. A restaurant that has not opened Billing yet has no subscription, so those tools wait for it. Trials can be extended by 1 to 60 days. | Owner request for a far richer console. Everything shown comes from tables the platform role may already read, so tenant privacy is unchanged. The day limits are the safest defaults. |
| A140 | The **Stakeholder overview** replaces the "All outlets" page (`/app/business`). It has a period filter (today, yesterday, 7 days, 30 days, this month, custom up to 92 days), an outlet filter, "Right now" cards per outlet, tiles compared with the period before, and three switchable views (Performance, Outlets, Menu and timing) drawn as area, bar, line and donut charts, each with a table view. It reads only, through the same report services as Reports (`getBusinessInsights`). New permission `business.view` (area Reports, needs `reports.view`) is the "Stakeholder overview" option in the access-level editor; Area Manager and Owner (view only) carry it. Admins always have it and start in the business view; everyone else keeps the floor screens until they switch it on (Settings, "Your view", or the Business/Outlet switch). The business view hides the floor screens (Orders, Kitchen, Tables, Billing, Counter); "Open outlet" moves to one outlet's floor. The view choice is a cookie (`kaleva-view`) that carries no authority: `viewModeFor` checks it against the permissions held on every use. | The owner asked for it on 2026-11-01. **Defaults chosen without an answer** (easy to change): the choice is per browser, not stored per person; viewers cannot change anything because the page only reads; a person who held `reports.view` over several outlets before this change no longer gets the overview until an Admin ticks "Stakeholder overview" on their access level (existing restaurants keep their own access levels, so an Admin adds it by hand). Custom dashboards (widgets a person arranges and saves) are the next step and are not built yet. |
| A141 | **Custom dashboards** on the Stakeholder overview. A person arranges widgets from a fixed catalogue (number tile, sales or orders over time, sales by outlet, orders by outlet, outlets side by side, best sellers, how guests pay, busiest hours, right now, needs a look, highlights) and saves them as a named dashboard; tabs above the overview switch between them. A dashboard stores widget choices only (table `dashboards`, jsonb list, up to 24 widgets), never a query: the server draws every widget from the same `getBusinessInsights` read, so a dashboard can only show what the person may see. A **shared** dashboard is made by an Admin (new admin-only action `dashboards.manage`) and read by everyone who holds `business.view`, who cannot change it; a **private** one belongs to its maker (up to 10 each; up to 20 shared). The database policy repeats the private rule. | The owner asked for it on 2026-11-01. **Defaults chosen without an answer** (easy to change): shared dashboards go to everyone with the overview, not to chosen access levels; who can see a dashboard cannot be changed after it is made; widgets are arranged with move up, move down and a width choice rather than drag and drop; every widget follows the page's period and outlet filters. |
| A150 | 8.2 to 8.6 | **New commercial model.** One core subscription per outlet (Kaleva POS, Rs 499 per 30 days), optional add-ons per outlet (Inventory Rs 99; CRM Rs 299, not for sale yet), and a free trial. No tiers. Staff, waiters, orders, tables, QR codes and menu items are never limited, so the plan limits and the 110% order stop are gone (`usage_records` stays as statistics). Prices, durations, trial length, trial add-ons, the payment window, reminder days are all edited by a Super Admin (Plans and pricing, Promo codes) and kept in the database. The starting values are written by migration 0028 and in `BILLING_DEFAULTS`. | The owner approved the direction on 2026-11-01. Seeds are only starting values. |
| A151 | 8.2 | **Access is computed, not stored.** An outlet holds only `trial_ends_at` and `paid_through` per product (`branch_entitlements`). Trial, active, payment window (grace) and expired are worked out from those dates and the billing settings on every request (`resolveAccess`). The one-row `subscriptions` summary exists only for Super Admin lists and counts and is never read for access. | The cron schedules are off (A95), so a stored status would go stale. Dates cannot. |
| A152 | 8.3 | **Periods are exact 24-hour days.** A purchase continues from the later of now, the current paid-through time and the end of a running trial, so paying early or during a trial never shortens anything and a trial's remaining days are kept. The payment window is counted from the exact end time, default 24 hours. Core stays usable in the window, add-ons pause at once. After the window an outlet is restricted: no new orders or sessions, but open tables can still be billed and closed, records stay readable and exportable, and the owner can pay. | PRD sections 4, 6 and 8 of the product direction. Open tables are never stranded (A60 kept). |
| A153 | 8.3 | **Money only moves on a verified webhook.** A checkout creates a `subscription_payments` row with a server-side price snapshot. Only an authenticated provider webhook (or a Super Admin recording an offline payment) applies it, once, under a row lock, with `applied_at` as the guard. The amount reported must equal the amount asked for. Redirects are never believed. Duplicate webhooks, a new event id for the same payment, and a payment for another restaurant all change nothing. Refunds are recorded and can take the paid days back, never below now. | PRD section 5.4. |
| A154 | 8.3 | **No provider is connected yet (Q8 stays open).** The generic provider completes a payment only in the sandbox (`devUiEnabled`), through the same signed webhook a real provider would send. In production, checkout says online payment is not available yet and a Super Admin can record an offline payment. UPI AutoPay mandates, collections, failure handling and cancellation are built against the same interface: a failed collection is recorded and the owner is told to pay by hand, which is different from a cancelled mandate; collections follow the provider's retry rules, with none of our own. The mandate cap is twice the cost of renewing everything for 30 days, never below Rs 1,000. | Which provider supports one-time UPI and AutoPay is not confirmed. |
| A155 | 8.3 | **Add-ons line up with the core subscription.** An add-on bought part-way through is charged at its daily rate only until the core subscription ends (a Super Admin setting, on by default). It needs the core product to be trial or active, or to be bought in the same checkout. Switching an add-on off keeps it running until its paid time ends and it is then not renewed. | PRD section 4.2. |
| A156 | 8.3 | **Existing restaurants keep their access.** Migration 0028 gives every outlet its entitlements: a paid restaurant keeps its paid-through date, a trial keeps its end, one with no subscription starts a fresh trial. The three old tiers are kept but retired. Restaurants the old dunning job suspended for non-payment are lifted (migration 0029). A new outlet shares the restaurant's trial window instead of restarting it, and an outlet added after the trial must be paid for before it takes orders. | Nobody loses access when this ships. |
| A157 | 8.3 | **The billing screens are back (reverses A97 for plan and subscription only).** Settings, Plan and subscription is on again for Admins, with pay or renew, UPI AutoPay, add-on switches, payment history, export and deletion. A banner for Admins shows a trial ending within a week, the payment deadline, or restricted mode. The Inventory, Purchases, Expenses and Guests screens stay hidden, so Inventory can be bought before its screens are shown. | Billing cannot work without its page. The rest of A97 is the owner's decision and is untouched. |
| A158 | 10 | **Guest data is permission-controlled in the services.** New permissions: `customers.view_history`, `customers.view_spend`, `customers.view_feedback`, `customers.marketing`, `customers.export`. A value a person may not see is `null`, never zero. Managers and view-only owners get history, spend and feedback by default; marketing and export are explicit. Opening a profile and exporting the guest list are audited. Marketing consent is per channel (SMS, WhatsApp, email), separate from receipts and loyalty, kept as history with an opt-out being a new row. The marketing audience and the marketing columns of an export need the `marketing` permission and the CRM module, which is not for sale, so nothing promotional can be sent yet. | PRD section 10. Legal review of consent wording and data retention is still needed. |
| A159 | 2.1 | **Shared devices use PINs.** A device signs in with one staff account. A team member taps their name and types a 4 to 6 digit PIN, and from then on the app acts as them (their permissions, their name on orders and in the audit log) through a signed cookie tied to that device's session and restaurant, for up to 10 hours. Admins never have a PIN. PINs are salted scrypt hashes, five wrong tries lock one for 15 minutes, and every failure reads the same. | PRD section 2.1 C. |
| A160 | 8.3 | **Billing jobs.** `/api/jobs/daily` now runs AutoPay collections, then the sweep (renewal reminders at the configured days, the overdue notice with the exact deadline, the final warning, the restricted-mode notice, the summary), then due deletions. Each notice is sent once (`billing_notices`). The Vercel cron schedules stay removed (A95), so reminders and AutoPay collections only run when the route is called with the CRON_SECRET. Access itself does not depend on it. An hourly schedule suits the 24-hour window best and may need a Vercel plan that allows it. | Reversing A95 is the owner's call. |
| A161 | 8.3 | **No GST on Kaleva's own invoices.** Kaleva is not GST-registered, so subscription prices are the amount charged, invoices carry no tax (`SERVICE_TAX_RATE_BP` is 0, the tax columns stay at 0) and the GST setting is removed from billing settings and checkout. This replaces the 18% in A60 for Kaleva's own invoices. Restaurants' own bills to their guests are unaffected. | The owner said Kaleva has no GST registration (issue #16). If Kaleva registers later, add a rate and the invoice layout after the accountant has reviewed it (H.6). |
| A162 | 8.3 | **The Back office screens are back, and an unpaid add-on is not there (reverses the rest of A97, except Printers, Integrations and the print screens).** Stock, Purchases, Expenses and Guests are in the menu again. Stock and Purchases show only for an outlet with the Inventory add-on in trial or paid. Guests shows only with the CRM add-on. The menu leaves the item out for Admins too, the permission screens list stock permissions only with Inventory, and the pages show an add-on notice. The services refuse as well: Inventory and Purchasing need `inventory`, and the guest book (list, profile, create, edit, consent, points, coupons, loyalty rules, feedback, export, marketing audience) needs `crm`. CRM is not sellable, so Guests stays closed until a Super Admin switches CRM on for a restaurant (an override, or days granted) or sets CRM to sellable. Billing-flow functions (link a bill to a guest, redeem points, apply a coupon) are not gated: they cannot be started without the guest book. | The owner asked that a restaurant that has not paid for Inventory or CRM does not see them, nor do its staff. To open the guest book for everyone, delete the `requireCrm` calls in `modules/crm/service.ts` and the `addon: "crm"` on the Guests menu item. |
| A163 | 5.9 | **The POS (`/app/pos`).** One screen for the service: a floor list on the left (every table and every walk-up or takeaway ticket), and three views: **Order** (the staff order screen), **Bill** (the same bill panel as Billing, shared in `components/staff/session-bill.tsx`) and **Counter** (the counter board). It needs `orders.create`; the Bill view also needs `billing.view`. No new permission, no new pricing and no new way to pay. | The owner wanted one place to take orders, bills and tokens. Reusing the existing screens keeps the server the only authority on prices and payments. Each table and ticket keeps its own unsent order in the browser while staff move between them; it is not saved if the tab is closed. |
| A164 | 6.4 | **Collected asks how the guest paid.** The Collected tap on the counter board opens a small sheet: Cash (with an optional cash received and the change to give back), UPI, Card or Other. The server records that method, with the change for cash, and the audit line carries it. Without a method the payment is still "other". | A105 said the split could be added later. The day's payment report and the expected cash now tell cash from UPI for counter orders. |
| A165 | 6.4 | **Not built: paying a counter order before it is ready.** A full payment settles the order, which frees its token and takes it off the counter board while the food is still being made (`recordPaymentTx`, `TOKEN_HOLDING_STATUSES`). The Billing screen already lets staff do this for walk-up and takeaway sessions. The POS sends those tickets to the Counter view instead of the Bill view. | Pay-first at the counter needs the order to stay on the board until it is handed over, which changes settlement and the token rule. It needs a decision before it is built. |
| A166 | 1.4 | **Home screen.** A cashier who can also place orders (the Cashier template) now starts at the POS. Someone who only takes money still starts at Billing. A waiter keeps the Orders inbox. `POS` is in the Today group for anyone with `orders.create`. | `homeRouteFor` and `NAV` in `modules/access/evaluate.ts`. Easy to reverse: remove the `orders.create` branch. |
| A167 | 9.6 | **Zomato and Swiggy are not built.** Nodedr does not have them either: its own checklist says "Swiggy/Zomato integration: Planned, None integrated". Direct order feeds from those apps are, as far as we know, only open to approved partners or through a middleman service. Confirm that before promising it to a restaurant. | Question, not a decision. Nothing was built or hidden for it. |

## Fewer database tables (issue #88)

The owner asked for a smaller database. The tables went from 129 to 99. The owner did not answer the five feature questions in `docs/schema-reduction-plan.md`, so the safest default was taken for each (A168 to A171). `docs/schema.md` lists every remaining table and is checked against the migrations by `pnpm db:doc-check`.

| # | Decision | Why and how to reverse |
|---|---|---|
| A168 | **Printing and integrations are removed, not just hidden (replaces the "hidden" part of A97).** Printer settings, the print queue, the `/api/print` routes, API keys, outbound webhooks and the sales feed are gone, with their tables (`printers`, `print_jobs`, `api_keys`, `webhook_endpoints`, `webhook_deliveries`). Browser printing of a bill and of QR codes still works. | They were switched off already and had no data. The code is in git before commit 9071469 and can be restored with its tables if the owner wants them back (also closes the questions in issue 17). |
| A169 | **UPI AutoPay is removed (replaces the AutoPay part of A157 and A160).** `mandates`, `mandate_events` and `billing_accounts` are gone, with the Billing card, the sandbox approval page, the AutoPay emails and the AutoPay step of the daily job. Subscriptions are paid by hand. | It was never shipped and no provider supports it yet (Q8). Restore from git before 9071469 when a provider is chosen. |
| A170 | **`bill_splits` is removed.** Split Bill left the bill screen earlier, so nothing used the table. | Restore from git before 9071469 if splitting returns. |
| A171 | **Loyalty and coupons, promo codes and Purchases were kept.** They are paid or planned features the owner brought back or has not decided on. Cutting loyalty and coupons would remove 4 tables, promo codes 2, Purchases 3 to 5. | Safest default: keeping can be undone later, cutting cannot be undone from the product. Ask again if the table count must fall further. |
| A172 | **Small tables became columns on the thing they describe.** Opening hours and special hours (JSON), service charge and the daily sold-out reset are on `branch_settings`; back-office limits and the setup wizard state are on `organizations`; translations are JSON on `menu_items` and `menu_categories`; a role's permissions are a list on `permission_sets`; a payment's lines are JSON on `subscription_payments`; an assignment's outlets and counters are lists on `staff_assignments`. | Fewer tables to protect and test, and one read instead of a join. The cost: a list or JSON column cannot be checked by a foreign key, so the services validate before saving, and the setup wizard funnel is now computed from the JSON (the "viewed" list is kept there). Migrations 0031 and 0033 copied every existing row. |
| A173 | **One `counters` table gives out every running number** (order number, counter token, invoice number, purchase order number, Kaleva's own invoice number). One upsert per number, so two requests cannot get the same one. | Replaces four tables. Its row-level security is restaurant-wide rather than outlet-wide; the services still pass the outlet. |
| A174 | **History moved into the audit log.** The menu history is `menu.<change>`, the copy kept when staff edit an order before confirming is `order.revised`, plan and add-on history is `entitlement_event.<type>`, and the counted cash on the Billing screen is the latest `billing.reconciliation_recorded` entry for the day. `audit_logs` has a new `entity_name` column for them. | One place for who-did-what. These entries now also show on the Activity screen. Each old row was copied across by migrations 0031 and 0033. |
| A175 | **Once-only billing notices use the idempotency store** (scope `billing_notice:<restaurant>`, remembered for 400 days) instead of their own table. | The key of every notice names its period, so an old key never comes up again. |
| A176 | **Kept on purpose, although they could have been merged:** `staff_pins` (secret hashes stay out of the memberships table), `webhook_events` (a log of what billing providers sent), `usage_records`, `tenant_deletions`, `subscription_invoices`, `subscription_refunds`, `plan_prices`, `entitlement_overrides`, `qr_credentials` (the public scan lookup policy would otherwise sit on the core tables table), `areas`, `media_assets` and `private_files`, the order and ticket status histories, `session_organizations`, `customer_verifications`. | Each one either holds data that should not mix with another table, is a real record in its own right, or would widen a security policy. The saving was one table each; not worth the risk. |

## Staff screens (issues #35, #42, #43)

| ID | Task | Decision | Why |
|---|---|---|---|
| A177 | 5.5 | **Staff screens refresh on a realtime signal.** The kitchen, orders, counter, floor and overview screens listen to the outlet's orders channel (every ticket, service request and session event is also published there) and re-read the page when something changes, one re-read per burst. Polling is only a fallback: every 60 seconds while the connection is up, every 15 seconds while it is not, not set up (no Ably key), or the person may not see the orders channel. Nothing runs while the tab is hidden. The token route now also returns the exact channels for the outlet on screen. Easy to reverse: change the two constants in `use-live-refresh.ts`. | Issue #42. Requests per minute per open screen drop from about 10 to about 1 when live. Not measured in a running app. |
| A178 | 4.8 | **Overview shows "Orders today".** The card counts orders placed on the outlet's business day, whatever their status. The Orders screen already lists every order, so #35's dead-end card no longer exists. | Issue #35. |
| A179 | 9 | **Issue #43 is not built.** Linking ordering guests to CRM profiles needs a decision on consent and on whether the phone number may be used across visits (HLD_4.5.3). The opt-in "sold out at zero stock" rule is also parked, because the Inventory screens are hidden (A97). Question for the owner: should ordering guests become CRM guests, with consent? | Needs the owner. Hidden screens. |
| A180 | 5.9 | **The bill screen shows only the money buttons a person may use (issue #73).** `SessionBill` builds one flag per button with `billPermissionsFor` and passes it to `BillScreen` as a required prop. Record Payment and Pay online need `payments.record`, Discount needs `discounts.apply`, Comp `comps.issue`, Void dish and Void bill `voids.issue`, Refund `refunds.issue`, attaching a guest `customers.manage`. A person who can do none of these sees the bill and the line "You can view this bill. Ask a cashier or manager to take payment." The server checks are unchanged. | Hiding is only a convenience. The Cashier template has no `refunds.issue` and the Branch Manager template has none either, so only Admins and access levels given it see Refund. |
| A181 | 5.8 | **Tables closed with money unpaid are reported and alerted (issue #74).** A close needs one of five reasons (Guest left without paying, Staff meal, Manager approved, Order mistake, Other) plus an optional note; the Server Action refuses any other reason, the service stays tolerant so older closes still read. The Reports page (Discounts tab) and the Daily close tab list each table closed with money unpaid for the business day: table, who closed it, reason, note, amount and time, with a total shown apart from sales and never added to it. A `session.closed` event with `unpaidPaise > 0` makes an outbox consumer write a `table_closed_unpaid` notification for the outlet, once per session, and a practice table writes none. The overview shows today's list to people who hold both `reports.view` and `sessions.close` at the outlet. | The write-off totals already existed (A, issue #55). What was missing was who, why and a nudge to managers. The notification row is stored for history; the overview card is what managers see today, because no screen reads the notifications table yet. |
| A182 | 5.8 | **Not built: manager approval to close above a limit (issue #74, step 4).** It needs the owner's decision on the limit and who counts as a manager. Default: waiters keep `sessions.close`, and every unpaid close is visible the same day. Question for the owner: should a close above a set amount ask a manager to approve on the same device, as a large discount does? | Easy to add later; nothing stored depends on it. |
| A183 | 5.6 | **Waiters on tables (issue #75).** A manager with `tables.manage` can set one waiter per table (migration 0033, table `table_waiter_assignments`, additive). The waiter must work at that outlet and hold `service.requests.respond`; a waiter cannot assign anyone. A call or bill request from an assigned table is shown **Yours** to that waiter, **dimmed** to everyone else for two minutes, then highlighted for everyone ("Needs anyone") if nobody is on the way; once someone is on the way it is normal again. A table with no waiter behaves exactly as before, and no request is ever hidden from anyone who can answer it. The floor tile shows the waiter's first name. "Yours" uses the acting person, so on a shared tablet it follows whoever entered their PIN. Every assign and unassign is audited. | The safe default from the issue: it can never hide a request. Easy to change: the two minutes is `ESCALATE_AFTER_MINUTES`. |
| A184 | 1.4 | **Assignments follow access.** A waiter is taken off their tables, with an audit row, whenever a change leaves them unable to answer calls at that outlet: deactivating them, changing or removing their assignment, or editing their access level. This runs in the same transaction as that change. The optional "My tables" filter on the floor is not built. | The issue asks that removing someone from the outlet clears their tables. |
