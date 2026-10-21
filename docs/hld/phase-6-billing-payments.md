# HLD — Phase 6: Billing and payments

**What this phase decides:** how money and tax are calculated, how one shared bill works, who can discount, how payments and closing behave, and how mistakes are corrected. **Depends on:** Phase 5. Requirements: `PRD_6.*` in [../prd.md](../prd.md).

IDs: `HLD_6.T.S`. Related: `Tech_6.*`, `UX_6.*`. Index: [README.md](./README.md).

---

## HLD_6.1 — Money and tax

### HLD_6.1.1 — Exact money [Decided]
Integer paise only. Every calculation is exact and repeatable.

### HLD_6.1.2 — Calculation order [Proposed]
Line amount, then discounts (bill-level discount spread across lines), then service charge, then tax per line, then round-off to the nearest rupee shown as its own line. The documented order is the only one used anywhere.

### HLD_6.1.3 — Accountant review [Open]
The calculation order, rounding, service-charge tax treatment and invoice fields are proposals until a chartered accountant confirms them for GST.

### HLD_6.1.4 — Snapshot [Decided]
The bill records the pricing and tax rules and whether prices included tax at the time it was made.

---

## HLD_6.2 — Bills

### HLD_6.2.1 — One bill per table session [Decided]
Every order in the session goes on one shared bill.

### HLD_6.2.2 — Frozen at first payment [Proposed]
The bill can change until the first payment is recorded. Then it is frozen so the amount owed cannot move while someone is paying.

### HLD_6.2.3 — Clear amounts [Decided]
A bill distinguishes total, paid, refunded and due, and its tax breakup.

---

## HLD_6.3 — Discounts, comps and voids

### HLD_6.3.1 — Reason and record [Decided]
Every adjustment needs a reason and is audited.

### HLD_6.3.2 — Limits by permission set [Proposed]
Each permission set has a maximum discount. Above it, someone with a higher limit must approve, and both people are recorded.

---

## HLD_6.4 — Payments

### HLD_6.4.1 — Cash and manual at launch [Decided]
Staff record cash and other manual payments. Online payment arrives in Phase 8. The payment design already allows it.

### HLD_6.4.2 — No double settlement [Decided]
Recording the same payment twice is impossible, and a bill cannot be paid beyond what is due.

### HLD_6.4.3 — Splitting [Decided]
A bill can be paid in parts, split by item, by person or by amount. It counts as paid when nothing is due.

### HLD_6.4.4 — Redirects never prove payment [Decided]
When online payments exist, only a verified message from the payment provider marks a payment as received.

---

## HLD_6.5 — Closing a session

### HLD_6.5.1 — Closes when fully paid [Decided]
A session closes when the bill is fully paid and no order is still waiting for confirmation. Staff must handle any waiting order first.

### HLD_6.5.2 — Nothing owed [Decided]
A session where every order was rejected or cancelled closes by itself, since there is nothing to bill.

### HLD_6.5.3 — Closed means final [Decided]
A closed session can be viewed, never reopened or edited.

---

## HLD_6.6 — Receipts and invoices

### HLD_6.6.1 — Printable receipts [Decided]
Receipts print on thermal paper and A4. Customers can open a time-limited receipt link after paying.

### HLD_6.6.2 — Numbered invoices [Proposed]
Invoice numbers run without gaps per outlet and financial year. Exact format follows the accountant.

---

## HLD_6.7 — Corrections

### HLD_6.7.1 — New entries, never edits [Decided]
Mistakes found after closing are fixed with refunds, voids or adjustment entries linked to the closed bill. The original stays untouched.

---

## HLD_6.8 — Reconciliation

### HLD_6.8.1 — Daily check [Decided]
Each business day, recorded payments are compared with bills, and counted cash with expected cash. Differences are recorded, not hidden.
