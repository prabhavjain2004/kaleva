# HLD — Phase 9: Back office and expansion

**What this phase decides:** the rules for inventory, suppliers, expenses, CRM, printers, integrations, languages and the future OTP verification. **Depends on:** Phases 6 to 8. Requirements: `PRD_9.*` in [../prd.md](../prd.md).

IDs: `HLD_9.T.S`. Related: `Tech_9.*`, `UX_9.*`. Index: [README.md](./README.md).

---

## HLD_9.1 — Inventory

### HLD_9.1.1 — Ledger of movements [Decided]
Stock changes are auditable movements, scoped to an outlet or a shared stock location.

### HLD_9.1.2 — When stock is deducted [Proposed]
Stock is deducted when an order is confirmed and restored if the order is cancelled or rejected before preparation.

### HLD_9.1.3 — Controlled adjustments [Decided]
Manual adjustments need a permission and a reason. Negative stock behaviour is configurable.

---

## HLD_9.2 — Suppliers and purchases

### HLD_9.2.1 — Traceable receiving [Decided]
Receiving stock creates stock movements linked to the purchase.

---

## HLD_9.3 — Expenses

### HLD_9.3.1 — Not sales [Decided]
Expenses are never mixed into sales. They belong to the right organisation and outlet and keep an audit trail.

---

## HLD_9.4 — Customer CRM and loyalty

### HLD_9.4.1 — Per restaurant [Decided]
Customer records belong to one restaurant. Restaurants never see each other's customers.

### HLD_9.4.2 — Verified numbers only [Decided]
Visits are linked only through a verified phone number. Unverified numbers never merge customers.

### HLD_9.4.3 — Consent [Decided]
Marketing consent is explicit, separate and revocable. Loyalty and coupon rules are validated on the server.

---

## HLD_9.5 — Printers

### HLD_9.5.1 — Software first [Decided]
The kitchen workflow works fully on screens. Printers are added later and never required.

---

## HLD_9.6 — Integrations

### HLD_9.6.1 — Documented only [Decided]
Only integrations with formal interfaces or partner programmes are built, each after a written feasibility review. Zomato is excluded, and no undocumented interfaces are used.

---

## HLD_9.7 — Multi-language

### HLD_9.7.1 — English first [Decided]
The product launches in English. Other languages, starting with Hindi, come later and need menu content translations and suitable fonts.

---

## HLD_9.8 — Customer phone OTP verification [Future scope]

### HLD_9.8.1 — Intended behaviour [Future scope]
A customer verifies their phone number with a one-time code before placing their first order. This was chosen as the target. It is not built now.

### HLD_9.8.2 — What it unlocks [Future scope]
Verified phones can be trusted as identity, so a restaurant can recognise returning customers, run loyalty and send consented messages.

### HLD_9.8.3 — Prerequisites [Open]
A provider decision, India's SMS registration for sender and templates, abuse and cost controls, and a decision on whether a device stays verified between visits.

### HLD_9.8.4 — Switch-on [Future scope]
Turned on by feature flag, first for one restaurant. Until then, Phase 4 keeps the step in place as an unverified name and phone entry.
