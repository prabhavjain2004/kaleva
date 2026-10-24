# Tech Approach — Phase 4: Public site and customer ordering

**What this phase delivers:** the landing page, restaurant public pages, QR scanning, customer details, shared table sessions, checkout and order tracking. **Depends on:** Phases 2 and 3. Requirements: `PRD_4.*` in [../prd.md](../prd.md).

IDs: `Tech_4.T.S`. Related: `HLD_4.*`, `UX_4.*`. Index: [README.md](./README.md).

---

## Tech_4.1 — Public routing and URL structure

### Tech_4.1.1 — Route map
| Path | Purpose |
|---|---|
| `/` | Landing page |
| `/login`, `/signup`, `/forgot-password` | Staff authentication |
| `/app/**` | Staff application |
| `/platform/**` | Super Admin console |
| `/t/[token]` | Table entry from a QR code |
| `/r/[token]` | Receipt link |
| `/[handle]` | Restaurant public page |
| `/[handle]/[outlet]` | Outlet public page |
| `/api/**` | Route Handlers |
| `/privacy`, `/terms` | Legal pages |

### Tech_4.1.2 — Handle resolution
- Static routes take priority over the dynamic `[handle]` segment, and every static segment is in `RESERVED_HANDLES` (see `Tech_2.3.4`).
- Middleware lower-cases the handle and redirects (308) to the canonical form, so `/HOTELDEEPALI` serves `/hoteldeepali`. An old handle redirects to the current one.

### Tech_4.1.3 — Rendering strategy
- Landing page is static. Restaurant pages use incremental static regeneration with cache tags `handle:{handle}` and `menu:{branchId}`, plus a small live island for availability. `/t/[token]` is fully dynamic and never cached.

### Tech_4.1.4 — Search engine support
- `generateMetadata`, canonical URLs, dynamic Open Graph images, a sitemap listing published restaurant pages, and `robots` rules that disallow `/app`, `/platform`, `/t/` and `/r/`.
- JSON-LD `Restaurant` and `Menu` data on restaurant pages.

### Tech_4.1.5 — Privacy of QR links
- `/t/` and `/r/` responses send `noindex` and `Referrer-Policy: no-referrer`.

---

## Tech_4.2 — Landing page and staff sign-in entry

### Tech_4.2.1 — Build
- A static server-rendered page with minimal client JavaScript. Optimised images, system-friendly fonts loaded through `next/font`. Targets: Largest Contentful Paint under 2.5 seconds on mobile 4G, no layout shift.

### Tech_4.2.2 — Sign-in entry
- A visible "Sign in" link in the header goes to `/login`. After sign-in, a user with several organisations picks one, then goes to `homeRouteFor(ctx)` (see `Tech_1.4.6`).

### Tech_4.2.3 — Calls to action
- "Create your restaurant" goes to sign-up. Prices are not shown until plans exist (Phase 8). Plans are then read from the database, never hardcoded.

---

## Tech_4.3 — Restaurant public page

### Tech_4.3.1 — Data loading
- `getPublicRestaurant(handle)` is cached with tags and returns an explicit data object of published fields only. It never returns raw table rows.

### Tech_4.3.2 — Shared menu component
- One `MenuBrowser` component with `mode="view"` (public page) and `mode="order"` (table entry). It is loaded as a server component with a small client part for search, filters and the cart.

### Tech_4.3.3 — Scan button
- A dynamically imported scanner opens the camera with `getUserMedia({ video: { facingMode: "environment" } })`. It decodes with `BarcodeDetector` where available and a lightweight fallback decoder otherwise.
- It accepts only URLs whose origin is the app's origin and whose path is `/t/{token}`, then navigates there. Anything else is ignored.
- The page allows the camera through `Permissions-Policy`. Denied, no-camera and unsupported states each show a clear message and instructions to use the phone's camera app instead.

### Tech_4.3.4 — Outlets
- For several outlets, the brand page lists them and links to `/[handle]/[outlet]`. Each outlet page loads its own effective menu, hours and address.

### Tech_4.3.5 — Hidden pages
- An unpublished page returns 404 and is not in the sitemap.

---

## Tech_4.4 — QR scanning and table context

### Tech_4.4.1 — Entry handler
- `/t/[token]` hashes the token, finds an active `qr_credentials` row, then the table, branch and organisation. It checks the table is enabled, ordering is enabled and the branch is open.
- Any invalid, revoked or unknown token returns the same generic not-found page, with no hint which case it was. The route is rate limited by IP.

### Tech_4.4.2 — Table context cookie
- On success the server sets a short-lived signed cookie holding organisation, branch and table ids and an expiry. Later calls use it instead of re-hashing the token, and each order re-checks the database.

### Tech_4.4.3 — Menu for the table
- The page loads the effective menu for the branch at the current time, filtered by schedule, and shows whether ordering is currently open.

---

## Tech_4.5 — Customer identity

### Tech_4.5.1 — Customer step
- At checkout the customer enters a name (2 to 40 characters) and an Indian mobile number validated to E.164 (`+91` followed by ten digits starting 6 to 9). A short privacy notice is shown. Marketing consent is off and separate.

### Tech_4.5.2 — Participants table
- `session_participants`: id, `table_session_id`, `organization_id`, display name, `phone_encrypted` (AES-256-GCM), `phone_hash` (HMAC-SHA-256 with a server-side secret, for matching), `phone_verified` (default false), `verification_method` (null), `device_token_hash`, created and last-seen times.

### Tech_4.5.3 — Verification interface [Decided: interface only]
- `PhoneVerifier` with `start(phone, context)` and `check(challenge, code)`. Registered providers today: `none`, which marks the step as skipped, and `dev`, which accepts a fixed code and works only in the development environment.
- A platform setting `customer_phone_verification` is `off` today. When off, the participant is created unverified immediately.
- No SMS provider, no challenge table and no sending code is built in this phase. See `Tech_9.8` for the future design.

### Tech_4.5.4 — Participant token
- A 256-bit random token in an `httpOnly` cookie, stored hashed against the participant. It is valid only for that table session and expires when the session closes. It authorises ordering, tracking, waiter calls and bill requests for that session, and nothing else.

### Tech_4.5.5 — Personal data handling
- Phone numbers are encrypted at rest, masked in staff screens (last four digits) unless the viewer has the specific permission, and never written to logs or to audit `before` and `after` values. Other participants see names only.

---

### Tech_4.5.6 — Customer sign-in with Google [Decided]
- A separate realm from staff: a second Better Auth instance (`getCustomerAuth`) with its own tables (`customer_users`, `customer_sessions`, `customer_accounts`, `customer_verifications`), its own cookie prefix (`kaleva_customer`) and its own address (`/api/customer-auth`, only `callback/google` is reachable). Google is the only provider. No password, no email sign-up, no account linking.
- Starting a sign-in is the Server Action `customer.google` on `/t/[token]`. It accepts only `/t/<token>` (optionally `?test=1`) as the place to return to and is rate-limited per address.
- `placeOrder` takes the signed-in customer as a fifth argument. For the first order of a visit it throws `sign_in_required` (401) when there is none, and asks only for a number (`customer_required`) when the account has none remembered. The name is the Google name, cleaned like a typed name. The participant keeps `customer_user_id`. A participant who already has a table cookie orders again without signing in.
- The number a customer types is encrypted into `customer_users.phone_encrypted` after the order commits. It stays unverified.
- With `GOOGLE_CLIENT_ID` or `GOOGLE_CLIENT_SECRET` unset the older typed name and number step is used.

## Tech_4.6 — Table sessions

### Tech_4.6.1 — Table
- `table_sessions`: organisation, branch, table, `status` (`open`, `bill_requested`, `closed`), `close_reason` (`paid`, `staff_closed`, `no_billable_orders`), `closed_by`, opened and closed times, `is_test`.
- A partial unique index on `table_id` where `status <> 'closed'` enforces one live session per table in the database.

### Tech_4.6.2 — Create or join
- `getOrCreateOpenSession(tx, tableId)` inserts with `ON CONFLICT` on that partial index, then selects the live row. Two phones submitting a first order at the same moment end up in the same session.

### Tech_4.6.3 — Join rules
- A session in `bill_requested` rejects new orders with a clear code. A disabled table rejects new sessions. A closed session means the next order starts a fresh one.

### Tech_4.6.4 — Stale sessions
- A scheduled job finds sessions open longer than the branch's alert threshold and notifies the manager. It never closes them.

---

## Tech_4.7 — Cart, checkout and order creation

### Tech_4.7.1 — Cart
- Client state kept in memory with `localStorage` as a backup, keyed by table and cleared when the session closes. It holds only item, variant and modifier ids, quantities and notes. Prices shown are estimates from the shared pricing function.

### Tech_4.7.2 — Order endpoint
- `POST /api/orders` with an idempotency key and the cart (plus name and phone on a first order). In one transaction it: validates the table context, prices the cart, gets or creates the session, creates or finds the participant, allocates an order number, inserts the order and its lines with snapshots, sets the status from the branch's confirmation mode, writes status history, emits `order.created` and stores the idempotency record.

### Tech_4.7.3 — Order numbers
- `branch_counters (branch_id, business_date, last_number)` is incremented with `INSERT ... ON CONFLICT DO UPDATE ... RETURNING`. Numbers restart each business day. Unique on branch, date and number.

### Tech_4.7.4 — Retries and duplicates
- Unique on organisation and idempotency key. A retry returns the stored response. The interface also disables the button after the first tap.

### Tech_4.7.5 — Failures
- All or nothing. Pricing issues come back as structured errors the cart can show (for example "Paneer Tikka is sold out").

### Tech_4.7.6 — Test orders
- Staff-initiated onboarding orders set `is_test` on the order and session.

---

## Tech_4.8 — Customer order tracking

### Tech_4.8.1 — Tracking endpoint
- `GET /api/session/orders` with the participant token returns the session's orders and their customer-facing status. Other participants appear by name only. The page polls every five seconds until realtime is available (see `Tech_5.5`).

### Tech_4.8.2 — Additional orders
- More orders from any participant in the open session create new order rows in the same session. The bill later adds them together.

### Tech_4.8.3 — Status wording
- A mapping from internal order status to simple customer wording (see `UX_4.8.1`).

### Tech_4.8.4 — Service actions
- Waiter call and bill request endpoints (see `Tech_5.6`) are available from the same page.
