# Tech Approach — Phase 7: Reports and daily operations

**What this phase delivers:** reports, daily closing, exports, staff activity and email notifications. **Depends on:** Phase 6. Requirements: `PRD_7.*` in [../prd.md](../prd.md).

IDs: `Tech_7.T.S`. Related: `HLD_7.*`, `UX_7.*`. Index: [README.md](./README.md).

---

## Tech_7.1 — Reporting definitions and data model

### Tech_7.1.1 — Definitions
- A single glossary in code and documentation: gross sales, discounts, net sales, tax, service charge, round-off, collections, outstanding, refunds, unsettled amounts. Every report uses these formulas and nothing else (see `HLD_7.1.1`).

### Tech_7.1.2 — Query approach
- Start with SQL over source tables, using views named `report_*` and indexes on organisation, branch and business date. Add daily aggregate tables (`daily_branch_sales`) only when measured performance requires them.

### Tech_7.1.3 — Business date
- Orders, bills and payments store `business_date`, computed at creation from the branch timezone and cut-off hour.

### Tech_7.1.4 — Reconciliation tests
- Tests assert that report totals equal sums over source transactions, including after refunds and corrections.

---

## Tech_7.2 — Daily closing

### Tech_7.2.1 — Table
- `daily_closes` (branch, `business_date`, status, expected cash, counted cash, variance, closed by, closed at).

### Tech_7.2.2 — Rules
- Closing a day summarises sales, collections, outstanding sessions and unsettled amounts. A payment recorded for a closed date is flagged. Reopening a closed day needs an Admin and is audited.

---

## Tech_7.3 — Reports

### Tech_7.3.1 — Report set
- Sales by date and branch, orders by status, item and category performance, average order value, discounts and cancellations, refunds and settlements, station preparation times, table and session metrics, cash versus sales versus outstanding.

### Tech_7.3.2 — Delivery
- Each report is a permission-checked server query with validated filters (branch, date range, status) and pagination. Branch scope follows the user's assignments.

---

## Tech_7.4 — Exports

### Tech_7.4.1 — CSV streaming
- A Route Handler on the Node runtime streams CSV. It requires the export permission, enforces a row limit, and writes an audit entry for every export.

### Tech_7.4.2 — Large exports
- Beyond the row limit, a job writes the file to a private store and emails a signed link that expires in 24 hours.

---

## Tech_7.5 — Staff activity and operations polish

### Tech_7.5.1 — Activity view
- Built from `audit_logs` filtered by actor, with the same permission and branch scoping as other screens.

### Tech_7.5.2 — Deactivation flows
- Polish and tests around deactivating staff, reassigning their stations and ending their sessions.

---

## Tech_7.6 — Email notifications and jobs

### Tech_7.6.1 — Jobs
- Inngest functions for email delivery, with retries and backoff and a dedupe key per message, so one event never sends twice.

### Tech_7.6.2 — Templates
- React Email templates sent through Resend, with plain-text versions. Non-critical mail includes an unsubscribe link. Critical mail (security, billing) does not.

### Tech_7.6.3 — Non-blocking
- Email and other notifications never run inside the order transaction. They are triggered by outbox events.
