# UX — Phase 6: Billing and payments

IDs: `UX_6.T.S`. Related: `PRD_6.*`, `HLD_6.*`, `Tech_6.*`. Index: [README.md](./README.md).

**What this phase delivers:** the cashier bill screen, discount and approval dialogs, payment recording, session closing, receipts and refunds.
**Depends on:** Phase 5.

Money always uses the `MoneyText` component with tabular figures, a rupee sign and two decimals only when needed. Negative amounts (discounts, refunds) are shown with a minus sign and a distinct style, never colour alone.

---

## UX_6.2 — Bill screen

### UX_6.2.1 — Layout [Decided]
```
+----------------------------------------------+----------------+
| Table 7 · Bill                  [Bill requested]| Pay            |
|----------------------------------------------|                |
| 2 x Paneer Tikka (Full)            Rs 640.00 |  Total  Rs 842 |
| 1 x Butter Naan                     Rs 60.00 |  Paid   Rs 0   |
| Order #039 · Asha                            |  Due    Rs 842 |
| 1 x Dal Makhani                    Rs 240.00 |                |
| Order #042 · Ravi                            | [Record payment]|
|----------------------------------------------| [Split bill]   |
| Subtotal                           Rs 940.00 | [Add discount] |
| Discount (10%)                     -Rs 94.00 |                |
| Service charge                      Rs 47.00 |                |
| GST 5%                              Rs 42.30 |                |
| Round off                           -Rs 0.30 |                |
| Total                              Rs 935.00 |                |
+----------------------------------------------+----------------+
```
- Left: the itemised bill grouped by order and customer name, then the charges breakdown. Right: totals and actions.
- On phones, the totals and actions sit in a sticky bottom area.
- The tax breakup by rate is shown below the totals.
- A "Frozen" chip appears after the first payment, with an explanation: "The bill cannot change after a payment is recorded."

### UX_6.2.2 — Bill states [Decided]
Chips: Open, Part paid, Paid. A paid bill shows the receipt actions and "Table closed".

### UX_6.2.3 — Orders still waiting [Decided]
If an order is waiting for confirmation the bill shows a warning: "1 order is still waiting for confirmation. Confirm or decline it before closing this table." The pay buttons still work for the confirmed amount until the last payment, where closing is blocked with the same text.

## UX_6.3 — Discounts, comps and voids

### UX_6.3.1 — Discount dialog [Proposed]
Choose percent or amount, enter a value, pick a reason from a list with a note. The dialog shows the person's limit: "You can give up to 10%." Above the limit it switches to "Needs approval" and asks an approver to enter their password on the same screen. The approver's name appears in the bill history.

### UX_6.3.2 — Comp and void [Decided]
On an item row: "Comp item" and "Void item". Both need a reason. The line stays visible, struck through, with the reason in small text.

### UX_6.3.3 — Audit hint [Decided]
Any adjustment shows "Recorded in the audit log" in the confirmation notice.

## UX_6.4 — Payments

### UX_6.4.1 — Record payment [Decided]
A sheet with method chips (Cash, UPI, Card, Other), an amount field pre-filled with the amount due, an optional reference, and for cash a "Cash received" field that shows the change to return in large type. Button: **Record payment**.

### UX_6.4.2 — Partial payments [Decided]
Entering less than the amount due records a part payment. The bill then shows Paid and Due clearly. The sheet states "Rs 400 will be recorded. Rs 442 will still be due."

### UX_6.4.3 — Split bill [Decided]
A "Split bill" sheet with three modes: **By amount** (add payments one by one), **By item** (assign items to people with chips) and **By person** (using the names of the people at the table). Each mode ends in a list of payments to record. A running "Left to collect" amount stays at the top.

### UX_6.4.4 — Duplicate protection [Decided]
After tapping Record payment the button is disabled while saving. If the connection drops, the screen checks before allowing a repeat and says "Checking whether that payment was saved…".

## UX_6.5 — Closing

### UX_6.5.1 — On full payment [Decided]
When due reaches zero the screen shows "Paid in full. Table 7 is free again." with receipt actions. No extra confirmation.

### UX_6.5.2 — Closed sessions are read-only [Decided]
Opening a closed bill shows a "Closed" banner, no edit controls and a "Make a correction" action for people with refund permission.

## UX_6.6 — Receipts

### UX_6.6.1 — Receipt layout [Decided]
80 mm width first (58 mm adapts), monospace numbers, `TicketSlip` styling. Order: restaurant name, address, GSTIN, invoice number and date, table, items with extras, charges breakdown, tax breakup, total in large type, payment methods, thank-you line. A print stylesheet for A4 exists too.

### UX_6.6.2 — Actions [Decided]
Print, Download, Copy link. The customer's receipt page is read-only and says "This link expires on {date}".

## UX_6.7 — Refunds and corrections

### UX_6.7.1 — Correction dialog [Decided]
Pick the payment or item, enter the amount, choose a reason, confirm. The summary says "This adds a refund of Rs 240 to the closed bill. The original bill does not change." The new entry appears in the bill history with who made it.

## UX_6.8 — Reconciliation

### UX_6.8.1 — Daily check [Decided]
A table by payment method with expected and counted columns, the difference in the final column and red when not zero. See `UX_7.2` for the daily close wizard.
