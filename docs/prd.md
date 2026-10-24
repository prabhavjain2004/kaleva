# KALEVA — Product Requirements (PRD)

**Product:** Kaleva — Restaurant Operating System
**Company:** NexGen FC
**Document version:** 2.0 (restructured into phases, topics and IDs)
**Status:** Working specification
**Initial market:** India
**Business model:** Multi-tenant B2B SaaS
**Primary focus:** Customer self-ordering and restaurant operations
**Inspiration:** The breadth of established restaurant POS and management platforms, without copying proprietary implementations.

---

## How to read this document

This is the single product-requirements file. It uses the same numbering as the other three documentation sets, so an item here lines up with the matching technical, design and UX items.

| Set | Folder or file | ID format |
|---|---|---|
| Product requirements (this file) | `docs/prd.md` | `PRD_P.T.S` |
| Tech approach | [tech-approach/](./tech-approach/README.md) | `Tech_P.T.S` |
| High-level design decisions | [hld/](./hld/README.md) | `HLD_P.T.S` |
| UI and UX | [ui-ux/](./ui-ux/README.md) | `UX_P.T.S` |

**ID scheme:** `PRD_P.T.S` where `P` is the phase, `T` is the topic inside that phase and `S` is the item inside that topic. `PRD_4.6.2` is item 2 of topic 6 of Phase 4. The same `P.T` means the same topic in all four sets: `PRD_4.6`, `HLD_4.6`, `Tech_4.6` and `UX_4.6` all cover table sessions.

**Rules**
- IDs are stable. They are never renumbered or reused. A replaced item is marked `Superseded by PRD_x.y.z`.
- Cross-references use IDs, never "see above".
- Status words: `[Decided]` agreed with the product owner. `[Proposed]` a recommendation awaiting confirmation. `[Future scope]` designed but not to be built now. `[Open]` needs a decision.
- Each item states what is required. Where useful it lists **Rules** (what must always be true) and **Acceptance** (how to tell it works).
- Words like *outlet*, *handle*, *table session* and *station* are defined in [glossary.md](./glossary.md).
- Work is tracked in [progress.md](./progress.md), which uses these phases and points back here by ID. Ideas and open questions live in [braindump.md](./braindump.md).

---

# Product overview

## Executive summary

Kaleva is a cloud-based, multi-tenant restaurant management platform. It helps restaurants manage customer self-ordering, menus, tables, orders, kitchen operations, billing, payments, staff, inventory and business reporting from one system.

The primary entry point is **self-ordering**. A customer finds a restaurant's public page or scans a table QR code, browses the digital menu for free, and places an order without waiting for a waiter. Orders flow into the restaurant's operations, where preparation stations receive tickets, staff manage progress, and authorised users handle billing and settlement.

Kaleva serves independent restaurants and chains from one shared platform with strict tenant isolation. It is built as a production SaaS product from the first commit.

## Vision

**Make running a restaurant simpler by connecting the customer, kitchen, service team and business owner in one platform.**

## Core promise

A restaurant can:
1. Register and create its own account.
2. Set up one or more outlets.
3. Configure its menu, tables, taxes and staff.
4. Get its own public page and generate QR codes for self-ordering.
5. Accept and manage customer orders.
6. Route orders to the right preparation stations.
7. Track preparation and service.
8. Generate bills and record payments.
9. Manage inventory and understand business performance as those modules arrive.
10. Manage its subscription without depending on NexGen FC for everyday operations.

## Product goals

- Make QR-based customer self-ordering the flagship feature.
- Build a complete order-to-settlement workflow.
- Support multiple restaurant businesses and outlets from day one.
- Reduce manual order entry by staff.
- Provide kitchen and preparation-station workflows.
- Provide reliable billing, tax calculations and payment records.
- Give owners operational and sales visibility.
- Allow self-service onboarding and configuration.
- Earn revenue through subscriptions and optional add-ons.
- Keep a modular foundation for integrations and expansion.

## Success metrics

Proposed targets, to be measured in production. They are not existing performance claims.
- Time from registration to first test order.
- Percentage of restaurants completing onboarding without assistance.
- Percentage of customer orders placed through self-ordering.
- Order placement success rate and duplicate order rate.
- Average time from order placement to preparation start, and to completion.
- Billing discrepancy and payment reconciliation rates.
- Active restaurants per month.
- Trial-to-paid conversion, retention and renewal.
- Support requests per active restaurant.

## Scope by phase

| Priority | Capability | Phase |
|---|---|---|
| P0 | Foundation, environments, quality gates | 0 |
| P0 | Multi-tenant foundation and access control | 1 |
| P0 | Restaurant onboarding, outlets, tables, public handle | 2 |
| P0 | Menu management and pricing engine | 3 |
| P0 | Landing page, restaurant public page, QR self-ordering | 4 |
| P0 | Order confirmation, tickets, kitchen and service dashboards, realtime | 5 |
| P0 | Billing, payment recording, receipts | 6 |
| P1 | Reports, daily close, staff activity, notifications | 7 |
| P1 | Platform console, subscriptions, entitlements, online payments | 8 |
| P1 | Inventory, suppliers, expenses | 9 |
| P1 | Customer CRM and loyalty | 9 |
| P2 | Printer integrations, third-party integrations, multi-language | 9 |
| Future scope | Customer phone OTP verification | 9 |
| Excluded | Zomato integration | Never |

The first priority is a complete, reliable workflow over a large collection of unfinished modules.

## Users at a glance

| Who | Kind | Summary |
|---|---|---|
| Super Admin | Platform | NexGen FC. The only platform role. |
| Admin | Restaurant staff | All permissions inside the restaurant. Several allowed, one is Owner. |
| Staff | Restaurant staff | Holds a permission set built by an Admin. |
| Customer | Public | Browses free. Scans a table QR to order. Not a restaurant user. |

Full definitions: `PRD_1.4`.

## Explicit exclusions

**Zomato integration is out of scope.** Kaleva must not depend on Zomato for self-ordering, kitchen operations, billing or daily management. No reverse engineering of private systems, undocumented endpoints or unauthorised access is permitted.

## Open product decisions

| # | Decision | Status |
|---|---|---|
| 1 | Auto-accept orders or staff confirmation | Resolved: per-outlet Admin switch, on by default (`PRD_2.2.1`) |
| 2 | Several phones ordering into one table | Resolved: yes, shared session (`PRD_4.6`) |
| 3 | Cancellation cutoffs after preparation starts | Proposed in `PRD_5.7.1`, awaiting confirmation |
| 4 | Online payments at launch | Resolved: cash and manual first, online in Phase 8 (`PRD_6.4.1`) |
| 5 | Payment provider and tax configuration | Open (`PRD_6.1.3`, `PRD_8.4.2`) |
| 6 | Takeaway at first release | Resolved: dine-in only |
| 7 | Authorising discounts, refunds, reopening, comps | Proposed in `PRD_6.3`. Reopening is not allowed (`PRD_6.5.3`) |
| 8 | Subscription expiry during active operations | Proposed in `PRD_8.6.2` |
| 9 | Pricing plans and usage limits | Open |
| 10 | Printer vendors and integrations | Open, after launch |
| 11 | Expected tenant, outlet and order volumes | Open |
| 12 | Data retention, export and deletion commitments | Open (`PRD_8.6.3`) |

## Product direction

Kaleva is not just a QR menu, a kitchen display or a billing application. It is a multi-tenant restaurant operating platform with self-ordering as its entry point.

The complete workflow the product must deliver: **tenant onboarding → outlet setup → menu configuration → table QR → customer self-order → order routing → kitchen preparation → service → bill generation → payment settlement → business reporting.**

Inventory, procurement, loyalty, printers and third-party integrations expand the platform after that workflow is stable.

**Product principle:** build the complete core workflow first, enforce tenant isolation from day one, and expand through clearly defined modules.

---

# Requirements by phase

Each phase lists its topics. Topic numbers match the other sets.

---

# Phase 0 — Foundation

**Delivers:** the project, environments, quality gates and shared conventions that every later phase relies on.

## PRD_0.1 — Product principles and architecture constraints

### PRD_0.1.1 — Core workflow first [Decided]
Build the complete order-to-settlement workflow before adding extra modules. Enforce tenant isolation from the first feature.

### PRD_0.1.2 — Production from the first commit [Decided]
There is no throwaway or trial build. Every feature meets the full definition of done (`PRD_0.4.1`).

### PRD_0.1.3 — Architecture principles [Decided]
- Start with a modular monolith.
- Keep one authoritative relational data store.
- Separate domain modules through explicit boundaries.
- Enforce tenant scoping in server-side services and data access.
- Use database transactions for critical order and financial operations.
- Use idempotency for retryable operations.
- Use a transactional outbox, or an equivalent durable event pattern, where needed.
- Keep secrets out of source control.
- Make migrations reversible or give them a documented recovery strategy.
- Design backups and restoration procedures before production launch.

### PRD_0.1.4 — Technology [Decided]
Next.js, React and TypeScript; PostgreSQL on Neon; Drizzle ORM; Zod; server-validated sessions; Ably for realtime; Inngest for background jobs; private object storage for sensitive files; Vercel for hosting. The detail is in [tech-approach/](./tech-approach/README.md). Do not add infrastructure merely because it is popular.

## PRD_0.2 — Environments and release

### PRD_0.2.1 — Two branches [Decided]
Exactly two permanent Git branches: `dev` (development) and `main` (production). Work is committed directly to `dev`. No feature, release or hotfix branches.

### PRD_0.2.2 — Environments [Decided]
| Environment | Branch | Database | Data |
|---|---|---|---|
| Development | `dev` | Neon `dev` branch | Test data only |
| Production | `main` | Neon production | Real tenant data only |
| Tests and CI | any run | A uniquely named schema inside the Neon development database, dropped after the run | Generated test data |

Secrets are separate per environment. Production never receives test or seed data. Automated tests run on the Neon development database inside per-run schemas and never touch other data. No Docker or local database is used.

### PRD_0.2.3 — Release rules [Decided]
- `main` is protected: no direct pushes, changes arrive only through a pull request from `dev`.
- Required checks before merge: lint, type check, unit and integration tests, tenant-isolation suite, migration check, end-to-end smoke test.
- `dev` merges into `main` with a merge commit, never squash or rebase.
- Force pushes and deletion are blocked on both branches.
- Merging into `main` deploys to production automatically.

Acceptance: a pull request with a failing isolation test cannot be merged.

### PRD_0.2.4 — Migrations and rollback [Decided]
Migrations run before the new version takes traffic and are backward compatible (add first, remove in a later release). The application rolls back to the previous deployment in one step. Database problems are fixed forward, and serious data loss uses point-in-time restore.

## PRD_0.3 — Data conventions

### PRD_0.3.1 — Money [Decided]
Money uses integer paise. Rates use integer basis points. No floating-point arithmetic for money.

### PRD_0.3.2 — Ownership for every entity [Decided]
Every entity has a documented owner, access policy, lifecycle and retention policy. The physical schema is designed and reviewed before migrations are written.

### PRD_0.3.3 — Snapshots and append-only records [Decided]
Orders and bills keep the names, prices, modifiers and tax details in force when they were created. Financial, stock and audit records are append-only. Corrections are new entries.

### PRD_0.3.4 — Time [Decided]
Times are stored in UTC and shown in the outlet's timezone. Each outlet has a business-day cut-off used by reports and order numbering.

## PRD_0.4 — Quality and definition of done

### PRD_0.4.1 — Definition of done [Decided]
A feature is not complete because its screen exists. Every feature has:
- Approved business logic and explicit acceptance criteria.
- Server-side validation and authorisation.
- Organisation and outlet scoping.
- Database migrations where needed.
- Unit and integration tests.
- Negative permission tests.
- Concurrency and idempotency tests where relevant.
- Loading, empty and error states.
- Audit events for sensitive actions.
- Updated documentation.
- Verified behaviour in the target environment.

### PRD_0.4.2 — Test layers [Decided]
Unit, integration, tenant-isolation and end-to-end tests. Production readiness is verified by tests and operational checks, not inferred from a successful build.

## PRD_0.5 — Reliability, security and observability

### PRD_0.5.1 — Required controls [Decided]
- Tenant and outlet isolation.
- Server-side role and resource authorisation.
- Secure authentication and session revocation.
- CSRF protection for cookie-authenticated state-changing requests.
- Rate limiting for sign-in, public ordering and sensitive actions.
- Input validation and output encoding.
- Secure file uploads and private file access where needed.
- Audit logging for sensitive operations.
- Payment webhook verification.
- Idempotent order and payment processing.
- Protection against concurrent session and settlement operations.
- Realtime authorisation and reconnection handling.
- Dependency and vulnerability scanning.
- Monitoring, error reporting and alerting.
- Database backup and restoration testing.
- A defined incident response and data-retention procedure.

## PRD_0.6 — Design system and accessibility

### PRD_0.6.1 — Requirements [Decided]
One consistent design system for all screens, usable on phones first, accessible to WCAG 2.2 AA, with loading, empty, error and success states on every screen. Detail in [ui-ux/](./ui-ux/README.md).

## PRD_0.7 — Application conventions

### PRD_0.7.1 — Server is the authority [Decided]
Prices, availability, permissions and totals are decided on the server. Client-submitted totals are never trusted.

### PRD_0.7.2 — Fail closed [Decided]
When access cannot be proven, the answer is no. Unknown, revoked and cross-tenant identifiers behave like "not found".

### PRD_0.7.3 — Safe retries [Decided]
Operations a client may retry (placing an order, recording a payment, webhooks) are idempotent.

### PRD_0.7.4 — Notifications never block [Decided]
Delivery of notifications is retryable and never delays or blocks core order processing.

---

# Phase 1 — Identity, tenancy and access

**Delivers:** sign-in, organisations and outlets, strict tenant isolation, the permission-set access model, staff management, Super Admin access and the audit trail.
**Depends on:** Phase 0.

**Data entities:** organisations, organisation memberships, users, sessions, invitations, branches (outlets), permission sets, permission set items, staff assignments, platform admins, support access grants, audit logs, idempotency records.

## PRD_1.1 — Staff authentication

### PRD_1.1.1 — Sign-in and sign-up [Decided]
Restaurant staff register and sign in with email and password. Sign-in is reached from the public landing page. Email is verified before the account is used. Password reset by email is supported.

Acceptance: an unverified account cannot reach `/app`. A reset link works once and expires.

### PRD_1.1.2 — Sessions [Decided]
Sessions are validated on the server and can be revoked. Deactivated staff lose access on their next request. Responses never reveal whether an email address is registered.

### PRD_1.1.3 — Separate identity realms [Decided]
Staff, Super Admin and customer participants are separate realms with separate sign-in and cookies. A credential from one realm is never accepted in another.

## PRD_1.2 — Organisations, outlets and memberships

### PRD_1.2.1 — Hierarchy [Decided]
Kaleva is one platform serving many independent businesses.
```
Kaleva platform
  Tenant A: Green Bowl Foods
    Indiranagar outlet
    Koramangala outlet
  Tenant B: Escape Bar & Kitchen
    Main outlet
  Tenant C: A restaurant group
    Outlet 1 · Outlet 2 · Outlet 3
```
An organisation owns its outlets, users, configuration and business records. Every outlet has its own tables, sessions, menu configuration, stations, orders and operational settings where applicable.

### PRD_1.2.2 — Several organisations per person [Decided]
A user may belong to several organisations with different access in each. Switching organisation revalidates the membership.

### PRD_1.2.3 — Single-outlet and multi-outlet [Decided]
The data always has at least one outlet. For a single-outlet restaurant the interface hides the outlet layer. Adding another outlet reveals it, with no data migration.

## PRD_1.3 — Tenant isolation

### PRD_1.3.1 — Requirements [Decided]
- Every tenant-owned resource has a validated organisation scope. Every outlet-owned resource has a validated outlet relationship.
- Tenant context comes from the authenticated identity and a validated membership, never from an organisation id sent by the browser.
- API endpoints, database queries, exports, uploaded files, background jobs and realtime channels all preserve tenant boundaries.
- Cross-tenant access attempts fail closed.
- Automated negative tests cover tenant isolation.
- Platform administrators have a separate permission model from restaurant Admins.

**Non-negotiable:** no restaurant may read, change or infer another restaurant's private data through the application.

Acceptance: using tenant B's credentials against tenant A's identifiers returns not-found or forbidden on every endpoint.

## PRD_1.4 — Access model: Super Admin, Admin and permission sets

### PRD_1.4.1 — Principles [Decided]
Kaleva has no long list of fixed restaurant job roles. It has one platform role, two kinds of restaurant staff and the public customer. Restaurants control staff access with **permission sets** built from a fixed catalog of permissions.
- The permission catalog is defined in code. Restaurants cannot invent permissions.
- Permission sets belong to an organisation. An Admin builds a set from catalog permissions and gives it a name and a short description.
- A staff member receives a set together with the outlets, and optionally stations, it applies to.
- Permissions are enforced on the server for every request. The interface only reflects them.

### PRD_1.4.2 — Super Admin [Decided]
The only platform role (NexGen FC). It manages tenants, subscriptions, plans and entitlements, platform settings and feature flags, platform health and usage, audit and security tools, and suspension and reactivation.
- It is separate from every restaurant account and cannot be gained through restaurant permissions.
- Access to a tenant's private data is restricted, justified with a reason and audited (`PRD_1.6`).
- A separate Support role is not part of the first release.

### PRD_1.4.3 — Admin [Decided]
Holds every permission inside the organisation and cannot be restricted. An organisation may have **several Admins**. One Admin is marked **Owner**. The Owner flag matters only for subscription and billing settings, transferring ownership and deleting the organisation. Admins manage outlets, settings, staff, invitations, permission sets, subscriptions and integrations, and can view cross-outlet reports.

### PRD_1.4.4 — Staff [Decided]
Holds exactly one permission set per assignment. A staff member can do only what that set allows, within the assigned outlets and stations.

### PRD_1.4.5 — Permission catalog [Decided]
Permissions are grouped by area and split into view and manage where read-only access makes sense.

| Area | Example permissions |
|---|---|
| Menu | `menu.view`, `menu.manage`, `menu.publish`, `menu.availability` |
| Tables and QR | `tables.view`, `tables.manage`, `qr.manage` |
| Orders | `orders.view`, `orders.create`, `orders.confirm`, `orders.cancel` |
| Kitchen tickets | `tickets.view`, `tickets.update`, `tickets.reassign` |
| Service | `service.requests.view`, `service.requests.respond` |
| Billing | `billing.view`, `billing.manage`, `payments.record` |
| Sensitive money actions | `discounts.apply` (with a maximum percentage), `refunds.issue`, `voids.issue`, `comps.issue` |
| Table sessions | `sessions.view`, `sessions.close`, `sessions.unlock_ordering`, `sessions.transfer` |
| Customers | `customers.view`, `customers.view_full_phone`, `customers.manage` |
| Reports | `reports.view`, `reports.export` |
| Staff | `staff.view`, `staff.manage` |
| Settings and public page | `settings.view`, `settings.manage`, `settings.hours` (special hours and the Open now switch only) |
| Inventory (Phase 9) | `inventory.view`, `inventory.manage`, `purchases.manage` |

**Admin-only actions** that cannot be put in a permission set: managing permission sets, subscription and billing settings, the ordering and tax settings in `PRD_2.2`, and deleting the organisation.

Sensitive permissions are separate so that Admins grant them deliberately.

### PRD_1.4.6 — Permission sets [Decided]
A set has a name, a short description, a list of catalog permissions and optional limits such as a maximum discount percentage. Starter templates are provided: Branch Manager, Cashier, Waiter, Kitchen / Station, Inventory Manager (when that module is enabled). Admins can use a template as is, clone and edit it, or build a set from scratch. A set assigned to staff cannot be deleted until they are reassigned. Templates are copied into the organisation and are not live links.

### PRD_1.4.7 — Staff assignments [Decided]
An assignment links **user + permission set + outlet scope + optional station scope**. A user may have different sets at different outlets. Station scope limits which tickets a user can see and update. The screen a user lands on comes from their permissions: ticket permissions land on the station queue, billing permissions land on billing.

### PRD_1.4.8 — Rules [Decided]
- Nobody can grant themselves permissions, change their own set or assign a set from another organisation.
- A set can contain only catalog permissions.
- An organisation always has at least one active Admin. The last Admin cannot be removed, demoted or deactivated.
- Permission changes apply immediately and are checked on every request, not cached in the session.
- Creating, editing or deleting sets, and assigning or changing a set, are audited.
- Deactivated staff lose access immediately, including active sessions.
- Cross-tenant use of a set or assignment fails closed and has negative tests.

Acceptance: after an Admin removes `refunds.issue` from a set, the next refund attempt by someone holding that set is refused without signing out.

### PRD_1.4.9 — Customer (public) [Decided]
Browse public pages and menus, scan a table QR, place orders and add to an existing table session after giving a name and phone number (`PRD_4.5`), view progress for their own table session, request assistance and the bill. Customers use a scoped session token and are not restaurant users.

## PRD_1.5 — Staff invitations and management

### PRD_1.5.1 — Features [Decided]
Staff accounts and invitations, outlet and station assignment, permission-set assignment, activation and deactivation, session revocation and activity history. Basic shifts and attendance are a later extension.

### PRD_1.5.2 — Rules [Decided]
- Invitations expire and are single use.
- An invitation carries the permission set and scope the person will receive.
- Users cannot elevate their own privileges.
- Deactivated staff lose access.
- Staff access only their permitted outlets and stations.
- Sensitive access changes are audited.

## PRD_1.6 — Platform Super Admin and audited access

### PRD_1.6.1 — Requirements [Decided]
- Super Admin signs in separately from restaurants, with two-factor authentication.
- Reading a tenant's private data requires a written reason, is time-limited and read-only, and is recorded in the audit log.
- The restaurant's Owner is informed when such access happens.
- Super Admin must not use ordinary restaurant accounts to reach tenant data.

## PRD_1.7 — Audit logging

### PRD_1.7.1 — Requirements [Decided]
Sensitive operations write an append-only audit record in the same transaction. A record shows who, what, when, old and new values and the reason. Personal data is redacted. Audit records cannot be edited or deleted by the application.

## PRD_1.8 — Rate limiting and security baseline

### PRD_1.8.1 — Requirements [Decided]
Rate limits on sign-in, password reset, invitations, public ordering and sensitive actions. Security headers. Validated input and encoded output. Secrets kept out of the repository.

---

# Phase 2 — Restaurant setup and onboarding

**Delivers:** guided, personalised onboarding, outlet settings, the restaurant's public handle, tables and QR codes, stations, taxes and the go-live checklist.
**Depends on:** Phase 1.

**Data entities:** onboarding progress and events, branch settings and hours, handles, public page settings, areas, tables, QR credentials, stations, tax rates, service charge settings.

## PRD_2.1 — Onboarding wizard and profile

### PRD_2.1.1 — Self-service onboarding [Decided]
A new restaurant can register an owner, verify email, create the organisation and first outlet, set its profile, hours and ordering rules, configure taxes, create or import menu items, add tables and generate QR codes, invite staff, choose its page address, place a test order and go live. Progress is shown with clear guidance when setup is incomplete.

### PRD_2.1.2 — Personalised questions [Decided]
Onboarding asks about eight things, and each answer changes the setup. Full design: [onboarding-ux.md](./onboarding-ux.md).

| # | Question | Effect |
|---|---|---|
| 1 | Kind of place | Starter menu template and suggested kitchen counters |
| 2 | Number of outlets: one, 2 to 5, 6 or more | Single-outlet or multi-outlet mode |
| 3 | Same menu at every outlet (multi only) | Shared menu with or without outlet price differences, or separate menus |
| 4 | One kitchen or several counters | Hides station screens for one kitchen |
| 5 | Tables and areas | Bulk-creates tables, prints QR sheet |
| 6 | Team size | "Just me" skips invitations |
| 7 | GST registered and tax on prices | Tax setup and price-includes-tax choice |
| 8 | How to build the menu | Opens the matching menu builder |

### PRD_2.1.3 — Resumable and skippable [Decided]
Each step is saved. Everything except the go-live essentials can be skipped and completed from a setup checklist on the dashboard.

### PRD_2.1.4 — Modes [Decided]
Single-outlet mode hides the outlet layer, wording says "your restaurant" and there is no outlet switcher. Multi-outlet mode shows the switcher and offers "Add another outlet" with copy of settings and menu.

## PRD_2.2 — Outlet settings

### PRD_2.2.1 — "Staff confirm orders" switch [Decided]
Admin settings, per outlet, on by default.
- **On:** a customer order arrives as `pending_confirmation`. Kitchen tickets are created only after staff confirm it. The confirmation timeout applies.
- **Off:** the order is accepted automatically when submitted and tickets are created at once. The order history records the acceptance as automatic, by the system.
- The customer sees "Waiting for the restaurant to confirm" when on and "Order received" when off.
- Changing the switch affects new orders only. Orders already waiting stay waiting until staff act. When an Admin turns it off, the screen shows how many orders are still waiting.
- Every change is audited with who, when, old and new value. Only Admins can change it.

Acceptance: with the switch off, an order placed by a customer appears on the kitchen board with no staff action, and its history shows "accepted automatically".

### PRD_2.2.2 — Prices include or exclude tax [Decided]
Admin setting, per outlet. Choices: "Menu prices include tax" or "Menu prices exclude tax (tax is added at billing)". Default is exclude. The owner confirms it during onboarding. GST handling must be confirmed with a chartered accountant before launch.
- It applies consistently to the customer menu, cart, bill and receipt, and the menu labels it clearly.
- Changing it affects new orders only. Existing orders and bills keep their snapshot. Menu prices are not recalculated, so the screen warns that the same prices will be read as including or excluding tax.
- Every change is audited. Only Admins can change it.

### PRD_2.2.3 — Other outlet settings [Decided]
Timezone, business-day cut-off, opening hours (several intervals per day, past midnight allowed), ordering on or off, confirmation timeout, how long a session can stay open before the manager is alerted. Ordering hours and service modes are configurable per outlet. Settings are per outlet and a new outlet copies them from the outlet it is created from.

## PRD_2.3 — Restaurant public identity

### PRD_2.3.1 — Handle [Decided]
Every restaurant has a unique **handle**, chosen during onboarding, that becomes its public address `domain/<handle>`, for example `domain/HOTELDEEPALI`.
- Handles are unique across the platform and case-insensitive. `/HOTELDEEPALI` and `/hoteldeepali` open the same page. The canonical form is lowercase.
- Format: letters, digits and single hyphens, 3 to 40 characters.
- Product words (`app`, `platform`, `api`, `login`, `signup`, `t`, `r` and similar) are reserved.
- An owner can change the handle. The old address keeps redirecting.
- Availability is checked as the owner types, with suggestions when taken.

### PRD_2.3.2 — Outlet addresses [Decided]
Each outlet has its own address `domain/<handle>/<outlet>`, unique within the restaurant. The restaurant address is the brand page and lists its outlets.

### PRD_2.3.3 — Public page content settings [Decided]
Admins, or staff whose set includes settings management, manage what the page shows: published or hidden, tagline, description, cuisine, logo, cover image, theme preset and accent colour, contact details shown, social links. Address, hours and phone come from the outlet.

## PRD_2.4 — Tables, areas and QR credentials

### PRD_2.4.1 — Tables [Decided]
Create tables with a label and number of seats, grouped by area (floor, indoor, outdoor and so on). Bulk creation ("Tables 1 to 20"). Enable or disable a table. Disabled tables accept no new sessions or orders.

### PRD_2.4.2 — QR codes [Decided]
- One unique QR code per table, pointing to `domain/t/<token>`.
- A QR code identifies a place, not an administrative identity.
- Tokens are unguessable, scoped to the table and outlet, revocable and rotatable.
- Rotation stops new scans with the old code. People already ordering are not interrupted.
- Admins can download and print QR codes, one per table or as a sheet.

Acceptance: after rotation, scanning the old code shows the neutral not-found page.

## PRD_2.5 — Preparation stations

### PRD_2.5.1 — Requirements [Decided]
Stations (for example Kitchen, Dosa, Meals, Bar, Coffee, Desserts) are configured per outlet without code changes. Menu items name a station key and each outlet maps keys to its own stations. Every outlet has a default station. An outlet with one kitchen shows no station screens.

## PRD_2.6 — Taxes and service charge

### PRD_2.6.1 — Tax setup [Decided]
Configurable tax rates with effective dates, so a rate change never alters past bills. GSTIN and legal name are stored and shown on receipts. Tax and invoicing must be reviewed against Indian rules before launch.

### PRD_2.6.2 — Service charge [Open]
Per outlet: off by default, a percentage, and whether it is taxable. Its tax treatment must be confirmed by an accountant.

## PRD_2.7 — Go-live checklist

### PRD_2.7.1 — Definition [Decided]
A restaurant is ready to go live when it has a name, an outlet, a table with an active QR code, a published menu item, a tax decision and a completed test order. The checklist is computed from real data each time.

### PRD_2.7.2 — Test orders [Decided]
Test orders are marked and excluded from reports, billing and stock.

---

# Phase 3 — Menu

**Delivers:** the full menu system and the pricing engine every order depends on.
**Depends on:** Phase 2.

**Data entities:** menus and categories, items, variants, modifier groups, modifiers, outlet overrides, schedules, media assets, featured items, menu change log.

## PRD_3.1 — Menu data model

### PRD_3.1.1 — Features [Decided]
Categories and subcategories. Items with images and descriptions. Variants, portions and sizes. Modifier groups and add-ons, required or optional, with minimum and maximum selections. Preparation station per item. Veg, non-veg or egg mark on every item.

### PRD_3.1.2 — Rules [Decided]
- Required modifiers must be selected and limits enforced on the server.
- Every item has at least one variant. Price lives on the variant.
- Historical order lines keep their original price and description.

## PRD_3.2 — Outlet overrides, availability and schedules

### PRD_3.2.1 — Overrides [Decided]
The menu belongs to the organisation. An outlet can override price, availability and visibility. An outlet value wins when set, otherwise the organisation value applies. This is the only inheritance rule.

### PRD_3.2.2 — Availability [Decided]
Items can be marked sold out by staff with permission. The change reaches customers without a page reload. Optionally sold-out items reset at the start of the next business day.

### PRD_3.2.3 — Time-based menus [Decided]
Categories or items can be limited to days and hours in the outlet's timezone. The server checks this again when an order arrives.

## PRD_3.3 — Images and file storage

### PRD_3.3.1 — Requirements [Decided]
Menu and brand images are publicly readable. Uploads are limited by type and size, stripped of location data and stored under the organisation's path. Unused images are cleaned up. Sensitive documents use private storage.

## PRD_3.4 — Publishing, preview and history

### PRD_3.4.1 — Requirements [Proposed]
Only published, available items can be ordered. Staff can preview the customer menu. A change log shows who changed what.

## PRD_3.5 — Import and export

### PRD_3.5.1 — Requirements [Decided]
Bulk CSV import and export. Imports are validated first, show errors by row and apply all or nothing.

## PRD_3.6 — Pricing engine

### PRD_3.6.1 — Requirements [Decided]
- Prices and availability are always validated by the server. Client-submitted totals are never trusted.
- Menu prices are checked against the current outlet configuration.
- Only published, available items inside their schedule can be ordered.
- A menu update never silently changes an existing order.
- Each order line stores item name, variant, unit price, modifiers, tax rate and whether prices included tax.

Acceptance: submitting a cart with a tampered price returns the true price or an error, never the tampered total.

## PRD_3.7 — Featured dishes

### PRD_3.7.1 — Requirements [Proposed]
The owner chooses the famous dishes shown on the public page, up to a small limit. A dish that is unpublished drops out automatically.

---

# Phase 4 — Public site and customer ordering

**Delivers:** the public landing page, each restaurant's own page, QR scanning, customer details, shared table sessions, cart, checkout and order tracking.
**Depends on:** Phases 2 and 3.

**Data entities:** table sessions, session participants, order counters, orders, order lines, order status history, idempotency records.

## PRD_4.1 — Public surfaces and addresses

### PRD_4.1.1 — Surfaces [Decided]
| Surface | Address | Who |
|---|---|---|
| Landing page | `/` | Everyone |
| Restaurant page | `/<handle>`, `/<handle>/<outlet>` | Everyone |
| Table entry | `/t/<token>` | Customers at a table |
| Receipt | `/r/<token>` | Customers after paying |
| Staff app | `/app` | Restaurant staff |
| Super Admin console | `/platform` | NexGen FC |

Staff sign-in is `/login`. Restaurant pages can be found by search engines. Table and receipt links are never indexed.

## PRD_4.2 — Landing page and staff sign-in entry

### PRD_4.2.1 — Landing page [Decided]
The root domain shows a public landing page: what Kaleva is, how it works, features, plans (once they exist) and common questions. Restaurant staff sign in from it. Customers do not sign in there.

### PRD_4.2.2 — Calls to action [Proposed]
A clear "Sign in" link and a "Create your restaurant" action. Prices are shown only when plans exist.

## PRD_4.3 — Restaurant public page

### PRD_4.3.1 — Content [Decided]
Restaurant name, logo, cover image, short description and cuisine. Opening hours, address and contact details. The famous dishes chosen by the owner. The full menu, view only. A "Scan table QR to order" button. For several outlets, an outlet list, and each outlet page shows its own menu, hours and address.

### PRD_4.3.2 — Rules [Decided]
- Viewing the page and menu is always free and never needs an account.
- Ordering is possible only through a table QR. The button opens the camera to scan one. Table QR codes also open the menu with ordering switched on.
- The owner controls what is shown and can hide the page. A hidden page returns not-found.

Acceptance: a visitor who has never signed in can read the full menu at `/<handle>` and cannot place an order from it.

## PRD_4.4 — QR scanning and table context

### PRD_4.4.1 — Requirements [Decided]
- Scanning validates the restaurant, outlet, table and whether ordering is open.
- Disabled tables and closed ordering hours reject ordering.
- Invalid, revoked and unknown codes all show the same neutral page.
- Customers cannot see another table's private orders by changing a URL or identifier.
- Ordering hours and service modes are configurable per outlet.

## PRD_4.5 — Customer identity

### PRD_4.5.1 — Browse free, order with details [Decided]
Browsing needs no identity. To place an order a customer provides a **name** and a **phone number**.

### PRD_4.5.2 — OTP verification [Future scope]
The target is to verify the phone number with a one-time code before the first order. **It is not built now.** Verification sits behind a provider interface and a setting, so it can be switched on later without changing the ordering flow. See `PRD_9.8`.

### PRD_4.5.3 — Current behaviour [Decided]
Name and phone number are collected and stored as **unverified** contact details on the session participant. They are never used to recognise or merge customers across visits.

### PRD_4.5.4 — Privacy rules [Decided]
- A scoped customer session token, with an expiry and limited permissions, identifies each phone in a table session. It never grants administrative access or exposes other tables' orders.
- Staff see phone numbers masked by default. Full numbers need the `customers.view_full_phone` permission.
- Other participants in the same session see names, never phone numbers.
- A customer's details belong to the restaurant that took the order. No restaurant can see another's customers.
- Customer tokens expire when the table session closes.
- Marketing consent is separate, off by default, explicit and revocable.

## PRD_4.6 — Table sessions

### PRD_4.6.1 — Concept: a shared room per table [Decided]
Internally each occupied table is a shared room. Customers are not told this and never see the word "session".
- A table has no session until the first order is submitted. Scanning and browsing create nothing.
- The first submitted order creates the session. Anyone who scans the same table's QR while it is open joins it through their own token.
- Everyone in the session can order whenever they want. All orders go on **one bill for the table**.
- The session stays open until the bill is fully paid or staff close it. Then the table is free. The next order creates a new session.
- A closed session is not deleted. Its orders, bill and payments are kept and can be viewed, not changed.

### PRD_4.6.2 — States [Decided]
`open → bill_requested → closed`

| State | Meaning |
|---|---|
| `open` | Customers can order. The bill updates as orders are confirmed. |
| `bill_requested` | Bill asked for by a customer or staff. **New orders are blocked.** |
| `closed` | Finished. Table is free. Read-only. |

Closed sessions record a reason: `paid`, `staff_closed` (with a reason, for example walked out or complimentary) or `no_billable_orders`.

### PRD_4.6.3 — Rules [Decided]
- A table can have at most one session that is not closed, enforced by the database.
- If two phones submit the first order together, one creates the session and the other joins it. Order creation stays idempotent.
- Anyone who scans an active table QR can join. Staff confirmation of each order (when on) keeps unwanted orders away from the kitchen.
- Each phone is a separate participant with an optional guest label, which supports splitting the bill by person.
- Disabled tables cannot start a session. If a table is disabled while a session is open, no new orders are accepted but the session can still be billed and closed.
- Authorised staff can unlock ordering after a bill request, returning the session to `open`.
- The bill includes confirmed orders that are not cancelled. Orders still pending confirmation are not billed.
- A session open longer than the outlet's alert threshold triggers an alert to the manager. Sessions are never closed automatically for being old.
- When a session closes, customer tokens for it expire and customers see a thank-you screen with a time-limited receipt link.

Acceptance: two phones scanning the same table and each placing an order produce two orders in one session and one bill.

## PRD_4.7 — Cart, checkout and order creation

### PRD_4.7.1 — Customer journey [Decided]
1. Customer finds the restaurant page or scans a table QR.
2. Kaleva validates restaurant, outlet, table and ordering status.
3. Customer browses the current menu.
4. Customer selects items and customisations.
5. The server validates availability, modifiers and prices.
6. Customer reviews the order and applicable charges.
7. Customer gives a name and phone number (verified by one-time code in a later release) and submits the order.
8. Kaleva creates the order. If confirmation is on, staff confirm it and tickets are created. If off, tickets are created at once.
9. Staff see the order in the relevant dashboards.
10. Customer sees the order's progress.
11. Staff complete preparation and service.
12. Customer requests or receives a bill.
13. An authorised payment flow settles the bill.
14. The session closes when the bill is fully paid or staff close it, and the table is free again.

### PRD_4.7.2 — Ordering features [Decided]
Mobile-friendly menu in a browser with restaurant branding. Categories, descriptions, images, variants, add-ons, modifier groups, sold-out indicators. Cart and quantity management. Item-level special instructions where allowed. Taxes and service charges shown on review. Order review and submission. Confirmation screen with order number. Additional orders in an active session. No customer app installation.

### PRD_4.7.3 — Rules [Decided]
- Every order request is idempotent, so a retry never creates a duplicate.
- The order stores price, item name, modifiers and tax details as they were at purchase.
- A menu update never changes an existing order.
- Order creation is all or nothing.
- The outlet's confirmation setting in force at creation is stored on the order.
- Order numbers are short, per outlet and business day, with a unique internal id behind them. [Proposed]
- Orders are scoped to their organisation, outlet and table session.

Acceptance: submitting the same order request twice creates one order.

## PRD_4.8 — Customer order tracking

### PRD_4.8.1 — Requirements [Decided]
Everyone in a session sees the session's orders and progress, with other people shown by name only. Nobody sees another table's orders. From the same page a customer can call the waiter and request the bill. Customer-facing wording uses simple states (waiting, confirmed, in the kitchen, ready, served).

---

# Phase 5 — Confirmation, kitchen and service

**Delivers:** the order lifecycle, staff confirmation, station tickets, kitchen and service dashboards, realtime updates and table control.
**Depends on:** Phase 4.

**Data entities:** order revisions, preparation tickets, ticket items, ticket status history, service requests, notifications, outbox events.

## PRD_5.1 — Order lifecycle and confirmation switch

### PRD_5.1.1 — States [Decided]
`pending_confirmation → confirmed → in_preparation → ready → served → settled`, plus `rejected` (only from pending) and `cancelled`.

### PRD_5.1.2 — Rules [Decided]
- Order states are explicit and only listed transitions are allowed.
- Order status stays distinct from ticket status.
- Every sensitive transition records the actor, time and reason.
- Completed or settled orders cannot be silently edited.
- Order creation and ticket creation are transactional or recoverable through a durable workflow.
- A pending order not handled within the outlet's timeout is escalated to the manager, and the customer sees honest wording.
- Behaviour depends on the confirmation switch (`PRD_2.2.1`).

### PRD_5.1.3 — Order features [Decided]
Customer QR orders and staff-created orders. Configurable order numbering. Item instructions. Status tracking and history. Search and filtering. Order detail for managers. Customer-facing status. Notifications for important changes.

## PRD_5.2 — Pending-orders inbox

### PRD_5.2.1 — Actions [Decided]
Staff with permission confirm, reject with a reason, or edit and then confirm. The inbox lists pending orders oldest first with table, name and age, and alerts loudly for new orders.

### PRD_5.2.2 — Editing before confirm [Proposed]
Staff may change an order before confirming it, for example to swap a sold-out item. The customer is told and the original is kept.

## PRD_5.3 — Kitchen order tickets and stations

### PRD_5.3.1 — Features [Decided]
Automatic ticket generation. Station-specific routing. Live ticket queue. Ticket acceptance and preparation states. Priority and elapsed-time indicators. Item notes and quantities. Manager visibility across stations. Ticket reassignment and exception handling. Parent order reference on every ticket. Ticket history.

### PRD_5.3.2 — Rules [Decided]
- One order can produce several station tickets, created when the order is confirmed.
- Every ticket belongs to the correct order and outlet.
- Station routing is configurable.
- Completing one station never marks the order ready while required tickets remain unfinished.
- Duplicate event delivery never creates duplicate tickets.
- Ticket updates are authorised by permission and station assignment.
- Failed ticket creation is recoverable and visible to managers.
- Physical printers are not required. The on-screen workflow works independently.

## PRD_5.4 — Boards and dashboards

### PRD_5.4.1 — Requirements [Decided]
Dashboards for the orders inbox, kitchen and stations, waiters and managers. Menus and home screens come from the permissions a person holds. Screens are built for tablets and phones used in a busy room: large targets, strong status cues, sound alerts and screens that stay awake. [Proposed for the floor design]

## PRD_5.5 — Realtime

### PRD_5.5.1 — Rules [Decided]
- The database is the source of truth. Realtime events are notifications, not authoritative records.
- Reconnecting clients resynchronise missed changes.
- Realtime subscriptions are authenticated and authorised.
- Item availability changes take effect without a full page refresh.

## PRD_5.6 — Waiter calls, bill requests and notifications

### PRD_5.6.1 — Requirements [Decided]
- Customers can call the waiter and request the bill. Duplicate requests fold into one.
- A bill request moves the session to `bill_requested`.
- Alerts: new orders, ticket updates, customer status updates, waiter calls, bill requests.
- Delivery is retryable, deduplicated and never blocks order processing.

## PRD_5.7 — Cancellations and exceptions

### PRD_5.7.1 — Rules [Proposed]
Cancellation and modification depend on order state and permission. Staff with the cancel permission can cancel until preparation starts. After that only staff with the void permission can cancel, with a reason, and the order is flagged as waste. Ticket reassignment between stations is allowed with permission.

## PRD_5.8 — Table board, transfer and manual close

### PRD_5.8.1 — Table board [Decided]
A live view of every table: whether it has a session, open orders, how long the oldest order has waited, bill state and service requests. Session history is viewable.

### PRD_5.8.2 — Transfer [Decided]
Staff with permission can move a session to a free table. History and audit records are preserved.

### PRD_5.8.3 — Manual close [Decided]
Staff with the close permission can close a session with a reason, for example a walk-out. The unpaid amount is recorded so reports show it. Table merge is a later extension.

---

# Phase 6 — Billing and payments

**Delivers:** accurate bills, discounts with limits, cash and manual payments, session closing, receipts, corrections and reconciliation.
**Depends on:** Phase 5.
Tax and invoice rules in this phase need chartered accountant review before launch.

**Data entities:** bills, bill lines, bill adjustments, discounts, tax configurations, payments, refunds, corrections, settlements, reconciliation records.

## PRD_6.1 — Money and tax engine

### PRD_6.1.1 — Exact amounts [Decided]
Integer paise only. Every calculation is exact and repeatable.

### PRD_6.1.2 — Calculation order [Proposed]
Line amount, then discounts (a bill-level discount is spread across lines), then service charge, then tax per line, then a round-off to the nearest rupee shown as its own line. The documented order is the only one used anywhere.

### PRD_6.1.3 — Accountant review [Open]
Calculation order, rounding, service-charge tax treatment and invoice fields stay proposals until a chartered accountant confirms them for GST.

### PRD_6.1.4 — Snapshot [Decided]
The bill records the pricing and tax rules applied and whether prices included tax.

## PRD_6.2 — Bills

### PRD_6.2.1 — Features [Decided]
Bill preview and itemised bill. One shared bill for all eligible orders in a table session. Configurable taxes and service charges. Split bills by item, person or amount. Receipts and bill exports.

### PRD_6.2.2 — Rules [Decided]
- A bill distinguishes total, amount paid, amount due, refunded amount and settlement status.
- The bill can change until the first payment is recorded, then it is frozen. [Proposed]

## PRD_6.3 — Discounts, comps and voids

### PRD_6.3.1 — Rules [Proposed]
- Every discount, comp and void needs a reason and is audited.
- Each permission set has a maximum discount percentage. Above it, a person with a higher limit must approve, and both are recorded.
- Refunds, discounts and voids are restricted to staff whose set allows them.

## PRD_6.4 — Payments

### PRD_6.4.1 — Cash and manual at launch [Decided]
Staff record cash and other manual payments. Online payment arrives in Phase 8. The payment design already allows it.

### PRD_6.4.2 — Rules [Decided]
- Prevent double settlement and duplicate payment recording.
- A bill cannot be paid beyond what is due. Cash change is tracked separately.
- Partial payments are supported. A bill is paid when nothing is due.
- Never mark a bill paid because a customer reached a success page.
- Online provider messages are verified and processed once. (Phase 8)

## PRD_6.5 — Session close rules

### PRD_6.5.1 — Close on full payment [Decided]
A session closes with reason `paid` when the bill is fully paid and no order is waiting for confirmation. Staff must handle any waiting order first.

### PRD_6.5.2 — Nothing owed [Decided]
A session where every order was rejected or cancelled closes by itself with reason `no_billable_orders`.

### PRD_6.5.3 — Closed is final [Decided]
A closed session can be viewed, never reopened or edited. Corrections use `PRD_6.7`.

## PRD_6.6 — Receipts and invoices

### PRD_6.6.1 — Requirements [Decided]
Printable receipts for thermal paper and A4. A time-limited receipt link for customers. Invoice numbers run without gaps per outlet and financial year. [Proposed] Content: restaurant name and address, GSTIN, invoice number and date, lines with modifiers, tax breakup, service charge, round-off, total and payment methods.

## PRD_6.7 — Refunds and corrections

### PRD_6.7.1 — Requirements [Decided]
Mistakes found after closing are fixed with refunds, voids or adjustment entries linked to the closed bill. The original is never edited. Entries need permission and a reason, and are audited.

## PRD_6.8 — Reconciliation

### PRD_6.8.1 — Requirements [Decided]
Each business day, recorded payments are compared with bills and counted cash with expected cash. Differences are recorded, not hidden. Settlement history is available.

---

# Phase 7 — Reports and daily operations

**Delivers:** trustworthy reports, daily closing, exports, staff activity and email notifications.
**Depends on:** Phase 6.

**Data entities:** daily closes, report views and aggregates.

## PRD_7.1 — Reporting definitions

### PRD_7.1.1 — Rules [Decided]
- One definition each for gross sales, discounts, net sales, tax, service charge, round-off, collections, outstanding, refunds and unsettled amounts, used by every report.
- Sales are distinguishable from cash collected and amounts outstanding.
- Reports reconcile against source transactions, including after refunds and corrections.
- Reports group by the outlet's business day.
- All reports enforce organisation and outlet permissions.

## PRD_7.2 — Daily closing

### PRD_7.2.1 — Requirements [Decided]
Closing a day summarises sales, collections, open sessions and unsettled amounts and records counted cash against expected cash. Reopening a closed day needs an Admin and is audited.

## PRD_7.3 — Reports

### PRD_7.3.1 — First set [Proposed]
Sales by date and outlet. Orders by status and service mode. Item and category performance. Average order value. Peak ordering periods. Discounts and cancellations. Refund and settlement reports. Station preparation times. Table and session metrics. Multi-outlet summaries.

## PRD_7.4 — Exports

### PRD_7.4.1 — Rules [Decided]
Exports need their own permission, are size-limited and audited. Large exports are delivered by an expiring link. Exports containing sensitive information are authorised and auditable.

## PRD_7.5 — Staff activity and operations

### PRD_7.5.1 — Requirements [Decided]
Admins see what staff did, drawn from the audit record and limited by the same scope rules. Restaurant administration also includes restaurant and outlet settings, table and menu management, order and ticket visibility, sales summaries and transaction history.

## PRD_7.6 — Email notifications and jobs

### PRD_7.6.1 — Requirements [Decided]
Email is the first channel (verification, invitations, escalations, subscription and billing reminders). SMS and WhatsApp are later options. Delivery is retried, deduplicated and never blocks order processing.

---

# Phase 8 — Platform admin and subscriptions

**Delivers:** the Super Admin console, plans and entitlements, subscription billing, online customer payments, usage limits and tenant lifecycle.
**Depends on:** Phases 1 and 6.

**Data entities:** plans, plan prices, subscriptions, entitlements and overrides, usage records, feature flags, webhook events, integration connections.

## PRD_8.1 — Platform admin console

### PRD_8.1.1 — Requirements [Decided]
A separate internal control plane for the tenant directory and status, subscription and entitlement management, usage and platform health, controlled support access, feature flags, incident investigation, audit and security events, tenant suspension and reactivation, and operational diagnostics. Access follows `PRD_1.6`.

## PRD_8.2 — Plans, subscriptions and entitlements

### PRD_8.2.1 — Features [Decided]
Configurable plans, trial periods, optional add-ons, checkout, renewal, upgrades and downgrades, usage tracking, feature entitlements, invoices and history, suspension and reactivation, cancellation flows.
Potential pricing dimensions: number of outlets, number of staff accounts, monthly order volume, advanced reporting, inventory and procurement, customer CRM and loyalty, integration access, custom branding, support level.

### PRD_8.2.2 — Rules [Decided]
- Pricing is configurable, never hardcoded.
- Subscription states: trial, active, past due, grace, suspended, cancelled, expired.
- Subscription status and plan limits are checked on the server and defined centrally. A hidden button is not enforcement.
- Failed payments trigger defined notifications and retries before restrictions.

## PRD_8.3 — Subscription billing and webhooks

### PRD_8.3.1 — Rules [Decided]
Payment webhooks are verified and processed once however many times they arrive. Razorpay is the candidate provider and is to be confirmed. [Open]

## PRD_8.4 — Online customer payments

### PRD_8.4.1 — Requirements [Decided]
Online payments use the same bill and payment logic as manual ones. Only a verified provider message marks a payment received. Provider records are reconciled with internal payments.

### PRD_8.4.2 — Open decision [Open]
Whether each restaurant brings its own gateway account or Kaleva collects for them is undecided. It changes onboarding, reconciliation and compliance.

## PRD_8.5 — Usage tracking and limits

### PRD_8.5.1 — Rules [Decided]
Soft limits warn and hard limits block new things. Live orders and payments are never cut off halfway.

## PRD_8.6 — Tenant lifecycle

### PRD_8.6.1 — Nothing silently deleted [Decided]
Expiry or suspension never deletes data. Restrictions are defined so active orders and financial records stay consistent.

### PRD_8.6.2 — Suspended restaurants [Proposed]
Staff see a clear banner. New customer sessions are blocked. Sessions already open can still be billed and closed.

### PRD_8.6.3 — Export and deletion [Open]
Owners can export their data. Deletion has a grace period and financial records are kept for the legally required time. Exact retention periods need a decision.

---

# Phase 9 — Back office and expansion

**Delivers:** inventory, suppliers, expenses, customer CRM and loyalty, printers, integrations, multi-language, and the future OTP verification.
**Depends on:** Phases 6 to 8. The architecture leaves room for all of it from the start.

**Data entities:** customers, customer consents, ingredients, recipes, stock locations, stock movements, suppliers, purchase orders, expenses, loyalty transactions, integration connections, external id mappings, phone verification challenges.

## PRD_9.1 — Inventory

### PRD_9.1.1 — Features [Decided]
Ingredient and stock-item catalogue, units, opening stock, receipts and adjustments, wastage and spoilage, low-stock alerts, stock valuation, recipe and ingredient mapping, theoretical consumption from sold items, transfers between outlets where permitted.

### PRD_9.1.2 — Rules [Decided]
- Stock movements are auditable transactions scoped to an outlet or an explicit shared location.
- Stock is deducted when an order is confirmed and restored if it is cancelled or rejected before preparation. [Proposed]
- Recipes account for variants and modifiers.
- Negative-stock behaviour is configurable.
- Manual adjustments need permission and a reason.
- Inventory never blocks the self-ordering launch.

## PRD_9.2 — Suppliers and purchase orders

### PRD_9.2.1 — Requirements [Decided]
Supplier directory, purchase orders and receiving, supplier invoices. Receiving stock creates traceable stock movements. Purchases belong to the right organisation and outlet. Approval rules can apply to larger purchases.

## PRD_9.3 — Expenses

### PRD_9.3.1 — Requirements [Decided]
Expense categories, entries with supporting documents, payment status and due dates, basic reports. Expenses are never treated as sales. Sensitive expenses can require approval. Financial records keep an audit trail.

## PRD_9.4 — Customer CRM and loyalty

### PRD_9.4.1 — Features [Decided]
Customer profiles, eligible order history, consent and communication preferences, feedback and ratings, coupons and promotions, loyalty points and rewards, repeat-customer metrics, retention reports.

### PRD_9.4.2 — Rules [Decided]
- Customer records belong to one restaurant.
- Visits are linked only through a **verified** phone number. Unverified numbers never merge customers.
- Marketing consent is explicit and revocable.
- Customer data is protected from unauthorised staff.
- Loyalty and coupon rules are validated on the server.

## PRD_9.5 — Printer integrations

### PRD_9.5.1 — Requirements [Decided]
The on-screen kitchen workflow stays complete without printers. Printers are added later and never required. Vendors are to be evaluated.

## PRD_9.6 — Third-party integrations

### PRD_9.6.1 — Rules [Decided]
Only integrations with formal interfaces or partner programmes are built, each after a written commercial and technical feasibility review. In scope for evaluation: payment gateways, email and messaging providers, accounting and reporting exports, approved delivery or ordering providers, printer vendors. **Zomato is excluded.**

## PRD_9.7 — Multi-language

### PRD_9.7.1 — Requirement [Decided]
Launch in English. Other languages, starting with Hindi, come later and need menu translations and suitable fonts.

## PRD_9.8 — Customer phone OTP verification

### PRD_9.8.1 — Intended behaviour [Future scope]
A customer verifies their phone number with a one-time code before placing their first order. This is the chosen target. It is **not built now** (`PRD_4.5.2`).

### PRD_9.8.2 — Prerequisites [Open]
A provider decision, India's SMS registration for sender and templates, abuse and cost controls, and a decision on whether a device stays verified between visits.

### PRD_9.8.3 — Switch-on [Future scope]
Turned on by feature flag, first for one restaurant. Verified phones can then link to customer records (`PRD_9.4.2`). Until then Phase 4 keeps an unverified name and phone entry in place.
