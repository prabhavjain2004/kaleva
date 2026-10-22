# Tech Approach — Phase 2: Restaurant setup and onboarding

**What this phase delivers:** onboarding, outlet settings, the restaurant handle, tables and QR codes, stations, taxes and the go-live checklist. **Depends on:** Phase 1. Requirements: `PRD_2.*` in [../prd.md](../prd.md).

IDs: `Tech_2.T.S`. Related: `HLD_2.*`, `UX_2.*`. Index: [README.md](./README.md). Flow design: [../onboarding-ux.md](../onboarding-ux.md).

---

## Tech_2.1 — Onboarding wizard and profile

### Tech_2.1.1 — State and autosave
- `onboarding_progress` (`organization_id`, step statuses JSON, updated timestamp) plus profile columns on `organizations`: venue type, outlet band, menu sameness, preparation style, team size, GST registered, menu start choice.
- Each step saves through a Server Action when the user moves on, and the wizard resumes from stored progress.

### Tech_2.1.2 — Interface mode
- `organizations.outlet_mode` is `single` or `multi`. It starts from the outlet answer and switches to `multi` when a second outlet is added. The data model is identical in both modes. Only navigation and wording change.

### Tech_2.1.3 — Funnel events
- `onboarding_events` (step, event: viewed, completed, skipped, abandoned, timestamp). It supplies the success metrics in the PRD without a third-party analytics tool.

### Tech_2.1.4 — Organisation creation transaction
- One transaction creates the organisation, the owner membership, the first branch (silently for single-outlet), a default station, default tax settings, default branch settings (confirmation on, prices exclude tax), the starter permission sets and the onboarding progress row.

---

## Tech_2.2 — Outlet settings

### Tech_2.2.1 — Branch settings columns [Decided]
- `branch_settings`: timezone, business-day cut-off hour, `order_confirmation_required` (default true), `confirmation_timeout_minutes`, `prices_include_tax` (default false), `stale_session_alert_hours`, `ordering_enabled`.
- Only Admins change `order_confirmation_required` and `prices_include_tax`. Every change is audited with old and new value.

### Tech_2.2.2 — Opening hours
- `branch_hours` with weekday, open time and close time, several intervals per day and intervals that pass midnight. Ordering availability is computed on the server in the branch's timezone.

### Tech_2.2.3 — Snapshot on order
- Each order stores the confirmation mode and tax mode that applied when it was created, so changing a setting later affects new orders only.

### Tech_2.2.4 — Adding an outlet
- "Add another outlet" copies settings, stations, tax configuration and (optionally) menu overrides from a chosen outlet in one transaction.

---

## Tech_2.3 — Restaurant public identity

### Tech_2.3.1 — Handles
- `handles` table: `handle` (case-insensitive unique across the platform), `organization_id`, `kind` (`organization` or `outlet`), `branch_id` for outlets, `is_current`, `redirect_to`. Outlet handles are unique within their organisation.
- Format: lowercase letters, digits and single hyphens, 3 to 40 characters. Input is lower-cased before checking.
- A changed handle keeps its old row with `is_current = false`, so the old address redirects permanently.

### Tech_2.3.2 — Availability check
- A rate-limited endpoint answers whether a handle is free, valid and not reserved, and offers suggestions (add the city, add a number).

### Tech_2.3.3 — Public page settings
- `public_page_settings`: `organization_id`, `published`, tagline, about text, cuisine tags, logo and cover media ids, theme preset, accent colour, social links, whether to show contact details.
- The theme accent is validated for contrast. The server computes the readable "on-accent" text colour. Free-form colours that fail contrast are rejected.
- Address, hours and phone come from the branch record.

### Tech_2.3.4 — Reserved handles
- A shared `RESERVED_HANDLES` constant includes every top-level route segment plus product words (`app`, `platform`, `api`, `t`, `r`, `login`, `signup`, `privacy`, `terms`, `help`, `pricing`, `about`, and similar).
- A test lists the folders under `src/app` and fails when a top-level segment is missing from the reserved list.

---

## Tech_2.4 — Tables, areas and QR credentials

### Tech_2.4.1 — Tables
- `areas` (branch, name, order) and `tables` (branch, area, label, seats, `status` enabled or disabled). Label is unique within a branch.

### Tech_2.4.2 — QR credentials
- `qr_credentials`: table, `token_hash` (SHA-256), `token_encrypted` (AES-256-GCM with an application key), `created_at`, `revoked_at`, `replaced_by`.
- The token is 16 random bytes in base64url, generated on the server. Lookup is by hash. The encrypted copy lets an Admin download the same QR again later without rotating it. [Proposed]

### Tech_2.4.3 — URL and rendering
- URL form: `https://<domain>/t/<token>`. Rendered as SVG with the `qrcode` library, error-correction level M or higher and a proper quiet zone.

### Tech_2.4.4 — Print sheets
- An HTML print stylesheet for A4 sheets with several QR cards, plus single SVG or PNG download per table and a zip of all.

### Tech_2.4.5 — Bulk creation
- "Tables 1 to 20" and similar patterns create rows and credentials in one transaction.

### Tech_2.4.6 — Revoke and rotate
- Rotating revokes the old credential and issues a new one. People already inside a table session keep ordering, because their access comes from a participant token and not from the QR (see `Tech_4.5.4`).

---

## Tech_2.5 — Preparation stations

### Tech_2.5.1 — Stations and keys
- `stations` (branch, `key`, name, order, `is_default`). The key (for example `kitchen`, `bar`) is what menu items point to, so one menu works for outlets that name or arrange stations differently.
- Every branch has a default station. A single-counter outlet only ever sees that one, and the station screens are hidden.

### Tech_2.5.2 — Staff station scope
- `staff_assignment_stations` limits which tickets a user sees (see `Tech_1.4.2`).

---

## Tech_2.6 — Taxes and service charge

### Tech_2.6.1 — Tax rates
- `tax_rates` (organisation, name, `rate_bp`, `valid_from`). Menu items reference a tax rate. Rate changes are new rows with a later `valid_from`, so past orders never change.

### Tech_2.6.2 — Registration details
- GSTIN and legal name are stored on the organisation or branch and shown on receipts. Format is validated, and the check digit is verified.

### Tech_2.6.3 — Service charge
- `service_charge_settings` per branch: enabled (default off), `rate_bp`, whether it is taxable. The tax treatment must be confirmed by an accountant (see `HLD_2.6.2`).

---

## Tech_2.7 — Go-live checklist

### Tech_2.7.1 — Computed checklist
- A function reads real data to decide each item: restaurant name set, at least one outlet, at least one table with an active QR, at least one published item, tax decision made, test order completed. It is recomputed on every load, with no stored flags that can go stale.

### Tech_2.7.2 — Test orders
- Orders and sessions have `is_test`. A test order placed from the onboarding flow is excluded from reports, billing totals and inventory. It is how the checklist knows the flow works end to end.

---

## Built notes (Phase 2)

- Modules: `onboarding` (steps, progress, events, checklist), `outlets` (settings, hours, add outlet), `stations`, `tables` (areas, tables, QR), `taxes`, `publicpage` (handles, page settings). Pure parts for browser code are exported from `@/modules/<name>/client`.
- Every table that points at an outlet uses a composite foreign key `(branch_id, organization_id)` to `branches`, so a row cannot reference another restaurant's outlet even where row-level security allows the `*` outlet scope.
- The go-live checklist has no stored flags. The menu and test-order items use probes registered by Phases 3 and 4.
- Routes: `/app/setup`, `/app/settings/*`, `/app/tables`, `/app/tables/print`, `/app/tables/qr/[tableId]`, `/app/tables/qr-zip`, `/api/handle-check`.
