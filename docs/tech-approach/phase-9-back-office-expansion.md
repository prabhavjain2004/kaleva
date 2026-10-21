# Tech Approach — Phase 9: Back office and expansion

**What this phase delivers:** inventory, suppliers, expenses, CRM and loyalty, printers, integrations, languages and the future OTP verification. **Depends on:** Phases 6 to 8. Requirements: `PRD_9.*` in [../prd.md](../prd.md).

IDs: `Tech_9.T.S`. Related: `HLD_9.*`, `UX_9.*`. Index: [README.md](./README.md).

Everything here is built after the core order-to-settlement workflow is stable, except that the architecture leaves room for it.

---

## Tech_9.1 — Inventory

### Tech_9.1.1 — Model
- `ingredients`, `units` with conversions, `stock_locations`, `stock_movements` (an append-only ledger: location, ingredient, quantity change, reason, reference), `recipes` linking items and variants to ingredient quantities.

### Tech_9.1.2 — Consumption rule [Proposed]
- Stock is deducted when an order is confirmed and restored when it is cancelled or rejected before preparation. Modifiers and variants adjust the recipe.

### Tech_9.1.3 — Rules
- Negative stock is configurable. Manual adjustments need a permission and a reason. Valuation uses weighted average cost.

---

## Tech_9.2 — Suppliers and purchase orders

### Tech_9.2.1 — Model
- `suppliers`, `purchase_orders` and lines, goods receipt, supplier invoices. Receiving creates stock movements.

---

## Tech_9.3 — Expenses

### Tech_9.3.1 — Model
- Categories, entries, due dates and payment status. Supporting documents are stored in the private file store. Approval rules apply above a configurable amount.

---

## Tech_9.4 — Customer CRM and loyalty

### Tech_9.4.1 — Per-restaurant customers
- `org_customers` belong to one organisation. A global table of phone identities is not exposed to restaurants.

### Tech_9.4.2 — Linking visits
- A customer record is linked across visits only through a **verified** phone number (see `Tech_9.8`). Unverified numbers are never used to match or merge.

### Tech_9.4.3 — Consent and loyalty
- `customer_consents` (purpose, granted, revoked, source). Loyalty ledger, coupons and feedback are validated on the server.

---

## Tech_9.5 — Printer integrations

### Tech_9.5.1 — Options to evaluate
- Browser printing for receipts first. For kitchen printers, evaluate a small local bridge using ESC/POS, a cloud print service, or WebUSB. A `print_jobs` queue decouples orders from printers.

---

## Tech_9.6 — Third-party integrations

### Tech_9.6.1 — Approach
- Outbound webhooks and an API key model, accounting export formats, and approved partners only. Each integration needs a written feasibility review. Zomato is excluded, and no undocumented interfaces are used.

---

## Tech_9.7 — Multi-language

### Tech_9.7.1 — Interface text
- A message catalogue library such as `next-intl`. Strings are kept whole so they can be translated.

### Tech_9.7.2 — Menu content
- `menu_item_translations` (item, language, name, description) with a fallback to the default language.

### Tech_9.7.3 — Fonts and scripts
- Devanagari and other Indic scripts need matching font families (see `UX_9.7.1`).

---

## Tech_9.8 — Customer phone OTP verification [Future scope]

Nothing in this topic is built yet. Phase 4 builds only the interface and the unverified path (see `Tech_4.5.3`).

### Tech_9.8.1 — Challenge table
- `otp_challenges`: id, organisation, table context, `phone_hash`, `code_hash` (HMAC), purpose, attempts, `expires_at` (about five minutes), status, created IP.

### Tech_9.8.2 — Provider adapters
- Candidates: MSG91, Twilio Verify, Firebase phone authentication, WhatsApp delivery. Select one in a decision record. SMS in India needs DLT registration (sender entity, header and approved templates), which must be arranged before sending.

### Tech_9.8.3 — Abuse and cost control
- Limits per phone, per IP, per table and per organisation per day, a cool-down between resends, a challenge after repeated requests, and a block on repeat sends to one number. India-only prefixes at first.

### Tech_9.8.4 — Verified identity
- On success `phone_verified` becomes true and `verification_method` is recorded. A verified-device cookie may allow repeat visits to skip the code for a period (open question).

### Tech_9.8.5 — Switch-on plan
- Turn on `customer_phone_verification` by feature flag, first for one organisation, then more. Staff screens show a verified badge. Verified phones can then link to `org_customers`.
