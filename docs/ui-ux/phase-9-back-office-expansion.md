# UX — Phase 9: Back office and expansion

IDs: `UX_9.T.S`. Related: `PRD_9.*`, `HLD_9.*`, `Tech_9.*`. Index: [README.md](./README.md).

**What this phase delivers:** the interface for inventory, suppliers, expenses, customer CRM and loyalty, printers, integrations, language switching, and the future OTP screens.
**Depends on:** Phases 6 to 8. Detailed screens are designed when each module is scheduled. The rules below keep them consistent.

---

## UX_9.1 — Inventory

### UX_9.1.1 — Principles [Proposed]
Stock list with search, unit and low-stock chips. Entering stock is one fast form (item, quantity, unit, reason). Stock history is a ledger table that cannot be edited. Low-stock alerts appear in the manager overview. Negative stock shows a clear warning label, not a hidden state.

## UX_9.2 — Suppliers and purchases

### UX_9.2.1 — Principles [Proposed]
Purchase orders follow a simple three-step status (Draft, Sent, Received). Receiving shows the expected lines and lets staff enter what arrived and what is short, with differences highlighted.

## UX_9.3 — Expenses

### UX_9.3.1 — Principles [Proposed]
Quick entry (amount, category, date, photo of the receipt), a list with filters and a payment-status chip. Expenses never appear in sales reports and the screen says so in a one-line note.

## UX_9.4 — Customer CRM and loyalty

### UX_9.4.1 — Customer list [Proposed]
Names with masked phone numbers by default, a "Show number" control for people with the permission, visit count and last visit. Consent status is a visible chip and marketing actions only list people who agreed.

### UX_9.4.2 — Loyalty and coupons [Proposed]
Rules are created with a plain-language builder ("Give 1 point for every Rs 100"). Customers see their points on the order tracking page only when verified phones exist.

## UX_9.5 — Printers

### UX_9.5.1 — Principles [Proposed]
Printing is optional. A "Print" button on tickets and receipts uses the browser first. Printer setup explains what hardware is supported, tests with a sample print and shows a clear failure message with next steps.

## UX_9.6 — Integrations

### UX_9.6.1 — Principles [Proposed]
An "Integrations" page lists available connections with status, what data moves, and a Disconnect button. Setup shows exactly what permission is being granted.

## UX_9.7 — Multi-language

### UX_9.7.1 — Language switching [Proposed]
A language switcher in the public and customer pages header, remembering the choice. Devanagari and other scripts use a matching family such as IBM Plex Sans Devanagari or Noto Sans Devanagari, with line height tuned for the script. Menu content falls back to English where a translation is missing, and the interface never shows a blank.

## UX_9.8 — Customer phone OTP screens [Future scope]

### UX_9.8.1 — Screens [Future scope]
Code entry, resend, change number and error states are specified in `UX_4.5.4`. When OTP is switched on, a verified badge appears next to the customer's name for staff, and the checkout sheet gains the code step. Nothing here is built now.
