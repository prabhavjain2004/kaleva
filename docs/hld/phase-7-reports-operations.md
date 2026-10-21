# HLD — Phase 7: Reports and daily operations

**What this phase decides:** the definitions reports use, daily closing, export control and notification principles. **Depends on:** Phase 6. Requirements: `PRD_7.*` in [../prd.md](../prd.md).

IDs: `HLD_7.T.S`. Related: `Tech_7.*`, `UX_7.*`. Index: [README.md](./README.md).

---

## HLD_7.1 — Definitions

### HLD_7.1.1 — One glossary [Decided]
Gross sales, discounts, net sales, tax, service charge, round-off, collections, outstanding, refunds and unsettled amounts have one definition each. Every report and export uses it.

### HLD_7.1.2 — Sales are not cash [Decided]
Reports keep sales separate from money collected and money still owed.

### HLD_7.1.3 — Reports reconcile [Decided]
Report totals must match the underlying transactions, including after refunds and corrections.

### HLD_7.1.4 — Business day [Decided]
Reports group by the outlet's business day, not by calendar midnight.

---

## HLD_7.2 — Daily closing

### HLD_7.2.1 — Closing a day [Decided]
Closing summarises sales, collections, open sessions and unsettled amounts, and records counted cash against expected cash. Reopening a closed day needs an Admin and is audited.

---

## HLD_7.3 — Reports

### HLD_7.3.1 — Scope [Decided]
Reports respect organisation, branch and permission. A person sees only the outlets and reports they are allowed to.

### HLD_7.3.2 — First set [Proposed]
Sales, orders by status, item and category performance, average order value, discounts and cancellations, refunds, preparation times, table metrics and cash versus sales versus outstanding.

---

## HLD_7.4 — Exports

### HLD_7.4.1 — Controlled [Decided]
Exports need their own permission, are limited in size, and every export is audited. Large exports are delivered by an expiring link.

---

## HLD_7.5 — Staff activity

### HLD_7.5.1 — Visible history [Decided]
Admins can see what staff did, drawn from the audit record and limited by the same scope rules.

---

## HLD_7.6 — Notifications

### HLD_7.6.1 — After the fact, retryable [Decided]
Notifications never delay or block an order. Delivery is retried and deduplicated.

### HLD_7.6.2 — Email first [Decided]
Email is the first channel. SMS and WhatsApp are later options.
