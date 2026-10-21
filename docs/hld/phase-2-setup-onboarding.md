# HLD — Phase 2: Restaurant setup and onboarding

**What this phase decides:** how onboarding behaves, what outlet settings mean, how restaurant addresses work and how tables, QR codes, stations and taxes are modelled. **Depends on:** Phase 1. Requirements: `PRD_2.*` in [../prd.md](../prd.md).

IDs: `HLD_2.T.S`. Related: `Tech_2.*`, `UX_2.*`. Index: [README.md](./README.md). Flow design: [../onboarding-ux.md](../onboarding-ux.md).

---

## HLD_2.1 — Onboarding model

### HLD_2.1.1 — Personalised, not generic [Decided]
Onboarding asks a few questions that each change the setup (kind of place, number of outlets, preparation style, tables, team size, GST, menu start). A question that changes nothing is not asked.

### HLD_2.1.2 — Resumable and skippable [Decided]
Progress is saved at each step. Everything except the go-live essentials can be skipped and finished from a setup checklist.

### HLD_2.1.3 — Interface modes [Decided]
Single-outlet and multi-outlet modes change wording and navigation, not data. "Add another outlet" switches a restaurant to multi-outlet mode.

---

## HLD_2.2 — Outlet settings

### HLD_2.2.1 — Staff confirm orders [Decided]
A per-outlet switch, on by default, controlling whether customer orders wait for staff confirmation before reaching the kitchen. Off means orders are accepted automatically. Only Admins change it, every change is audited, and it affects new orders only.

### HLD_2.2.2 — Prices include or exclude tax [Decided]
A per-outlet Admin setting, defaulting to exclude. It affects new orders only. Existing orders and bills keep what applied when they were created. Changing it does not recalculate menu prices, so the screen warns the owner that the same numbers will be read differently.

### HLD_2.2.3 — Settings are per outlet [Decided]
A new outlet copies the settings of the outlet it is created from.

---

## HLD_2.3 — Public identity and addresses

### HLD_2.3.1 — Restaurant handle [Decided]
Every restaurant has a unique handle, chosen during onboarding, which becomes its public address: `domain/<handle>`.

### HLD_2.3.2 — Case-insensitive [Decided]
`/HOTELDEEPALI` and `/hoteldeepali` open the same page. The canonical form is lowercase.

### HLD_2.3.3 — Reserved and changeable [Decided]
Some words belong to the product and cannot be used. An owner can change their handle later and the old address keeps redirecting.

### HLD_2.3.4 — Outlet pages [Decided]
The restaurant page is the brand page and lists the outlets. Each outlet also has a page at `domain/<handle>/<outlet>`.

### HLD_2.3.5 — Owner controls the page [Decided]
The owner decides what the page shows and can hide it entirely. Appearance can be customised within safe limits (see `UX_2.3`).

---

## HLD_2.4 — Tables and QR codes

### HLD_2.4.1 — QR identifies a place, not a person [Decided]
A table QR code points to a table and branch. It carries no identity and no administrative power.

### HLD_2.4.2 — Unguessable and revocable [Decided]
Tokens are random and long, can be revoked and can be rotated. Rotating stops new scans with the old code, while people already ordering are not interrupted.

### HLD_2.4.3 — Disabled tables [Decided]
A disabled table accepts no new sessions or orders.

---

## HLD_2.5 — Preparation stations

### HLD_2.5.1 — Routing by key [Decided]
Menu items name a station key. Each outlet maps keys to its own stations, so one menu can serve outlets laid out differently.

### HLD_2.5.2 — Single counter simplicity [Decided]
Outlets with one kitchen see one default station and no station screens.

---

## HLD_2.6 — Taxes and service charge

### HLD_2.6.1 — Rates over time [Decided]
Tax rates have effective dates, so changing a rate never alters past bills.

### HLD_2.6.2 — Accountant review [Open]
Service-charge treatment, GST handling and invoice fields must be reviewed by a chartered accountant before billing launches. Defaults in the documents are proposals until then.

---

## HLD_2.7 — Go-live

### HLD_2.7.1 — Definition [Decided]
A restaurant is ready to go live when it has a name, an outlet, a table with a QR code, a published menu item, a tax decision and a completed test order.

### HLD_2.7.2 — Test orders [Decided]
Test orders are marked and excluded from reports, billing and stock.
