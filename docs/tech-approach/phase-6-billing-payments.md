# Tech Approach — Phase 6: Billing and payments

**What this phase delivers:** bills, discounts, cash and manual payments, session closing, receipts, corrections and reconciliation. **Depends on:** Phase 5. Requirements: `PRD_6.*` in [../prd.md](../prd.md).

IDs: `Tech_6.T.S`. Related: `HLD_6.*`, `UX_6.*`. Index: [README.md](./README.md).

Tax and invoice rules in this phase must be reviewed by a chartered accountant before launch (see `HLD_6.1.3`).

---

## Tech_6.1 — Money and tax engine

### Tech_6.1.1 — Money type [Decided]
- All amounts are integer paise. Helper functions add, subtract and multiply by a basis-point rate with half-up rounding. Floating-point numbers are never used for money. Database columns are `bigint`.

### Tech_6.1.2 — Calculation order [Proposed]
1. Line amount = (variant price + modifiers) × quantity.
2. Line discounts are applied.
3. A bill-level discount is spread across lines in proportion to their amount, using the largest-remainder method so the pieces add up exactly.
4. Service charge is computed on the discounted subtotal.
5. Tax is computed per line on the discounted line amount, plus its share of the service charge when the charge is taxable. Each line's tax is rounded to paise, then summed.
6. A round-off line brings the total to the nearest rupee, shown separately.

### Tech_6.1.3 — Tax-inclusive prices
- When the branch setting says prices include tax, tax is extracted from the price as `price × rate / (100 + rate)` and recorded in the same breakdown. The snapshot records which mode applied.

### Tech_6.1.4 — Test fixtures
- Golden fixtures with expected totals, supplied or checked by the accountant, run in CI.

---

## Tech_6.2 — Bills

### Tech_6.2.1 — Tables
- `bills` (session, `status` = `open`, `partially_paid`, `paid`, `void`, `frozen_at`, totals) and `bill_lines` (snapshots from confirmed, non-cancelled orders). One live bill per session.

### Tech_6.2.2 — Recalculation and freezing [Proposed]
- While the bill is open it is recalculated from the session's orders. Ordering stops when the bill is requested (see `Tech_5.6.2`). The first recorded payment freezes the bill (`frozen_at`) so the amount cannot change under the cashier.

### Tech_6.2.3 — Totals
- Columns: subtotal, discount, service charge, tax total, round-off, total, paid, refunded, due. `due = total − paid + refunded`.

### Tech_6.2.4 — Tax breakup
- A per-rate breakdown stored with the bill for invoices and reports.

---

## Tech_6.3 — Discounts, comps and voids

### Tech_6.3.1 — Adjustments
- `bill_adjustments` (bill, `type` = percent discount, amount discount, comped line, voided line, coupon; value; required reason; applied by; approved by). Each adjustment is audited.

### Tech_6.3.2 — Limits and approval [Proposed]
- The permission set carries a maximum discount percentage. An adjustment above the limit needs an approver whose set allows it. The approver confirms on the same device by re-entering their password, and the approval is recorded with both people.

---

## Tech_6.4 — Payments

### Tech_6.4.1 — Table [Decided: cash and manual at launch]
- `payments` (bill, `method` = cash, manual UPI, manual card, other; `amount_paise`; reference; recorded by; `idempotency_key` unique; `status`; for cash `tendered_paise` and `change_paise`). Provider columns are nullable and unused until Phase 8.

### Tech_6.4.2 — Concurrency
- The bill row is locked (`SELECT ... FOR UPDATE`) while a payment is recorded. A payment larger than the amount due is rejected, except cash change, which is tracked separately.

### Tech_6.4.3 — Split and partial payments
- Partial payments are several payment rows. Splitting by item assigns bill lines to payer groups (`bill_splits`). Splitting by person uses the session participants. Splitting by amount is simply several payments. The bill is `paid` when due reaches zero.

### Tech_6.4.4 — Provider interface
- A `PaymentProvider` interface for Phase 8, so manual and online payments share the same bill logic.

---

## Tech_6.5 — Session close rules

### Tech_6.5.1 — Close on full payment
- In the transaction that records the final payment, if due is zero and no order is still `pending_confirmation`, the session closes with `close_reason = paid`. Participant tokens for the session stop working immediately.

### Tech_6.5.2 — Other closes
- Manual close (see `Tech_5.8.3`) and `no_billable_orders`, which fires when every order in a session is rejected or cancelled and nothing is owed.

### Tech_6.5.3 — Immutability [Proposed]
- Once a session is closed, the service refuses changes to its orders, lines and bill. A database trigger on the critical tables rejects them as a second guard. Corrections are new entries (see `Tech_6.7.1`).

---

## Tech_6.6 — Receipts and invoices

### Tech_6.6.1 — Receipt view
- An HTML receipt with print styles for 58 mm and 80 mm thermal paper and for A4. PDF export can follow.

### Tech_6.6.2 — Invoice numbers
- A gapless sequence per branch per financial year, assigned under a lock when the bill is paid. Exact format follows the accountant's guidance.

### Tech_6.6.3 — Customer receipt link
- A signed, expiring token at `/r/[token]`, shown on the thank-you screen. Marked `noindex`.

### Tech_6.6.4 — Content
- Restaurant name, address, GSTIN, invoice number and date, lines with modifiers, tax breakup, service charge, round-off, total, payment methods.

---

## Tech_6.7 — Refunds and corrections

### Tech_6.7.1 — Entries not edits [Decided]
- `refunds` (payment, amount, reason, issued by) and `bill_corrections` link to the closed bill. They reduce collected amounts in reports on the date they were made. The original bill never changes.

### Tech_6.7.2 — Permission
- Requires the refund permission, a reason and an audit record.

---

## Tech_6.8 — Reconciliation

### Tech_6.8.1 — Daily comparison
- A query compares payments by method with bill totals for a business day and lists differences. At daily close (see `Tech_7.2`) staff enter the counted cash, and a `reconciliation_records` row stores expected, counted and variance.
