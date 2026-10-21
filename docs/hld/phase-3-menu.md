# HLD — Phase 3: Menu

**What this phase decides:** the menu model, outlet inheritance, availability, publishing and who decides prices. **Depends on:** Phase 2. Requirements: `PRD_3.*` in [../prd.md](../prd.md).

IDs: `HLD_3.T.S`. Related: `Tech_3.*`, `UX_3.*`. Index: [README.md](./README.md).

---

## HLD_3.1 — Menu model

### HLD_3.1.1 — One catalogue, branch differences on top [Decided]
The menu belongs to the organisation. Outlets can override price, availability and visibility. A branch value wins when set, otherwise the organisation value applies. This inheritance rule is the only one.

### HLD_3.1.2 — Every item has a variant [Decided]
An item with no real choice has one default variant. Price always lives on a variant, so ordering and snapshots work the same for every item.

### HLD_3.1.3 — Modifiers [Decided]
Modifier groups have minimum and maximum selections and can be required. The server enforces them.

### HLD_3.1.4 — Dietary mark [Proposed]
Every item shows a vegetarian, non-vegetarian or egg mark, as is expected on Indian menus.

---

## HLD_3.2 — Availability and schedules

### HLD_3.2.1 — Sold out is instant [Decided]
Staff with the right permission can mark an item sold out, and customers see the change without reloading their session.

### HLD_3.2.2 — Time-based menus [Decided]
Categories or items can be limited to certain days and hours in the outlet's timezone, and the server checks this again when an order arrives.

---

## HLD_3.3 — Media

### HLD_3.3.1 — Public images [Decided]
Menu and brand images are publicly readable because public pages show them. Anything sensitive (expense receipts, exports) uses private storage when it exists.

---

## HLD_3.4 — Publishing

### HLD_3.4.1 — Draft and published [Proposed]
Only published, available items can be ordered. Publishing changes status and refreshes cached pages. It does not copy the menu.

### HLD_3.4.2 — History for people, snapshots for orders [Decided]
A change log lets staff see what changed. Orders keep their own snapshots, so history is never needed to rebuild an order.

---

## HLD_3.5 — Import and export

### HLD_3.5.1 — Safe import [Decided]
Imports are validated first and applied all-or-nothing, with a readable error report.

---

## HLD_3.6 — Pricing authority

### HLD_3.6.1 — One function, server decides [Decided]
A single pure pricing function validates a cart and produces lines and totals. The browser uses it for estimates. The server's result is the only one that counts, and client-submitted totals are never trusted.

### HLD_3.6.2 — Snapshot every line [Decided]
Each order line stores item name, variant, unit price, modifiers, tax rate and tax mode as they were.

---

## HLD_3.7 — Featured dishes

### HLD_3.7.1 — Owner-curated [Proposed]
The owner picks the famous dishes shown on the public page, up to a small limit. Choosing from real sales data is an idea for later.
