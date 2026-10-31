# Kaleva — Glossary

Shared vocabulary for every document and every agent. When two words mean the same thing, this file says which one to use **in code and docs** and which one to show **to people**. People-facing wording is also listed in `UX_0.1.4`.

## Business and tenancy

| Term | Meaning | In the interface |
|---|---|---|
| Platform | The Kaleva system run by NexGen FC | — |
| Organisation | One restaurant business that uses Kaleva. The tenant. Owns users, settings, menu and data. | "Restaurant" |
| Outlet / branch | One physical location of an organisation. Code uses `branch`. | "Outlet" (hidden for single-outlet restaurants) |
| Single-outlet mode | Interface mode for an organisation with one outlet. The outlet layer is hidden. Data is unchanged. | — |
| Multi-outlet mode | Interface mode with an outlet switcher. | — |
| Tenant | Another word for organisation, used in technical text only | never shown |
| Handle | The restaurant's public address name, for example `hoteldeepali`. Unique platform-wide, case-insensitive, lowercase canonical. | "Page address" |
| Outlet handle | An outlet's name inside the restaurant's address: `/<handle>/<outlet>` | "Outlet address" |

## People and access

| Term | Meaning |
|---|---|
| Super Admin | NexGen FC's only platform role |
| Admin | Restaurant staff with every permission in their organisation. Several allowed. |
| Owner | The Admin flagged for subscription, ownership transfer and deleting the organisation |
| Staff | Restaurant staff who hold a permission set |
| Permission | One catalog entry such as `orders.confirm`. Defined in code. |
| Permission set | A named group of permissions an Admin builds. Shown as an "access level". |
| Staff assignment | user + permission set + outlet scope + optional station scope |
| Customer | A diner. Not a restaurant user. |
| Participant | One customer phone inside one table session, with a name and phone number |
| Realm | A separate identity space with its own sign-in: staff, Super Admin, customer participant |

## Ordering

| Term | Meaning | In the interface |
|---|---|---|
| Table | A seat group in an outlet with its own QR code | "Table" |
| Area | A group of tables (indoor, rooftop) | "Area" |
| QR credential | The table's random token that the QR code points to | — |
| Table session | The shared "room" for an occupied table. Created by the first order, closed when the bill is paid or staff close it. | never shown |
| Order | One submission from a participant. A session can have many. | "Order" |
| Order line | One item in an order with its price and name copied at purchase | "Item" |
| Order number | Short per-outlet, per-business-day number | "Order #042" |
| Pending confirmation | Order waiting for staff approval | "Waiting for the restaurant" |
| Station | A preparation area (Kitchen, Bar, Dosa) | "Kitchen counter" or its name |
| Station key | A short code on a menu item that each outlet maps to its own station | — |
| Ticket / KOT | The slip for one station's part of an order | "Ticket" on the kitchen board only |
| Service request | A waiter call or a bill request | "Call waiter", "Request bill" |

## Menu

| Term | Meaning |
|---|---|
| Item | A dish or drink |
| Variant | A size or portion with its own price. Every item has at least one. |
| Modifier group | A set of add-ons or choices with minimum and maximum selections |
| Modifier | One choice inside a group, possibly with a price change |
| Override | An outlet's own price, availability or visibility that wins over the organisation's value |
| Effective menu | The menu after overrides, schedules and availability are applied |
| Featured dishes | The famous dishes the owner shows on the public page |
| Dietary mark | Veg, non-veg or egg mark on an item |

## Money and billing

| Term | Meaning |
|---|---|
| Paise | The smallest rupee unit. All money is an integer number of paise. |
| Basis points | Rates as integers: 500 = 5% |
| Bill | The one shared bill of a table session |
| Frozen bill | A bill that can no longer change because a payment was recorded |
| Adjustment | A discount, comp or void on a bill |
| Comp | A complimentary item |
| Void | Removal of an item or bill |
| Correction | A refund, void or adjustment entry added after a session closed. Never an edit. |
| Round-off | The line that brings the total to the nearest rupee |
| Business day | The outlet's trading day, using its cut-off hour. Used by reports and order numbers. |
| Daily close | End-of-day summary with counted cash against expected cash |

## Engineering terms

| Term | Meaning |
|---|---|
| Modular monolith | One deployable app divided into modules with strict boundaries |
| Scoped data layer | The only way to reach the database for tenant data. It sets the organisation for the transaction. |
| RLS | Row-level security in PostgreSQL. A second wall behind the scoped data layer. |
| Isolation suite | Tests that try to cross tenant boundaries and must fail |
| Idempotency key | A value that makes a repeated request safe |
| Outbox | A table of events written with the change, delivered afterwards |
| Snapshot | A copy of names, prices and tax details stored on an order or bill |
| Fail closed | When access is unclear, the answer is no |
| ADR | A short decision record |

## Status words used in the documents

`[Decided]` agreed with the product owner · `[Proposed]` recommendation awaiting confirmation · `[Future scope]` designed, not to be built now · `[Open]` decision needed · `Retired` item no longer used, ID kept.

## Billing words

**Entitlement**: what one outlet may use of one product, held as a trial end and a paid-through time. Access is worked out from those dates.

**Payment window**: the short time after an outlet's paid period ends in which the POS keeps working while payment is awaited. Counted from the exact end time. Add-ons pause at once. It is a Super Admin setting and is never described as a free extra.

**Restricted mode**: what an outlet is in after the payment window: no new orders, but records, exports, open bills and billing stay open. Nothing is deleted.

**Add-on**: an optional paid module per outlet, such as Inventory. It needs the core subscription to be trial or active.

**Mandate**: the owner's approval for UPI AutoPay to collect a renewal. Nothing is collected without one.
