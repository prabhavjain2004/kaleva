# Counter service (walk-up cafes)

Status: **built on `dev` (2026-10-27)**. Features 1 to 11 below are in. The decisions made while building are A101 to A110 in [braindump.md](./braindump.md). This file stays the brief; when the work is split into tasks, give them IDs in [progress.md](./progress.md) and point the `PRD_`, `HLD_`, `Tech_` and `UX_` items back here.

Where to find it: the setup question on the About step (and in Settings), the Counter QR on the setup step and the Counter screen, the board at `/app/counter`, staff Quick Order at `/app/orders/new`, tokens in `src/modules/orders/token.ts`, the board and the two taps in `src/modules/orders/counter.ts`, and the checks in `tests/integration/counter-service.test.ts`.

## The problem

Some outlets have no dedicated tables. Guests walk up, the staff take the order and remember people by face, and the food is served directly. The owner works with two or three helpers. Kaleva today assumes a table: every order belongs to a table and a shared table session, and a QR code identifies one table.

A counter outlet needs one QR for the whole place, one separate order per person, and a small token number to call out.

## What the code does today

- `orders.tableId` and `orders.tableSessionId` are required ([schema.ts](../src/modules/orders/schema.ts)).
- A table can have only one live session (`table_sessions_one_live_uq`), and everyone who scans that table joins it.
- `orders.orderNumber` restarts each business day per outlet and is unique per outlet and day (`orders_number_uq`).
- `session_participants.phone_encrypted` and `phone_hash` are required, and the first order of a visit asks for sign-in and a phone ([place-order.ts](../src/modules/orders/place-order.ts)).
- The customer tracking page is found through the participant cookie ([tracking.ts](../src/modules/orders/tracking.ts)).
- Setup already asks how food is prepared (`prep_style`), so a new question fits the existing flow.

## Decisions

| # | Decision | Why |
|---|---|---|
| D1 | Setup asks "How do your guests get their order?": served at a table, collected at the counter, or both. | Counter-only outlets must not be forced through tables. They can add tables later. |
| D2 | One Counter QR per outlet, stored as a special table row (`kind = counter`). | Menu, pricing, tickets and billing all keep working without a second ordering path. |
| D3 | A counter order is its own session. The one-live-session rule does not apply to counter rows. | Strangers must never share a tab. |
| D4 | The token is a small display number: 1, 2, 3 from the start of each business day, at most 3 digits (999). After 999 it wraps to 1 and skips any token still in use. | Staff call it out loud. The internal order ID and `orderNumber` stay long and unbounded. |
| D5 | The token is a separate column from `orderNumber`. | Wrapping would break the unique index on `orderNumber`. |
| D6 | Only two staff actions on the counter board: **Ready**, then **Collected**. No accept step and no in-between kitchen states in counter mode. | The team has no time for more taps. |
| D7 | No payment step before the order. Tapping **Collected** closes the order as paid (cash or UPI at handover). | These outlets do not take payment first. |
| D8 | Staff can place an order themselves (Quick Order). The customer learns the token because the staff say it aloud. | Many walk-ups will not scan the QR. |
| D9 | Phone is optional in counter mode. QR customers still sign in with Google. | Staff and customers have no time to type a number. |
| D10 | A QR customer with an uncollected order cannot place another. | Without prepayment this is the cheap guard against prank orders. |

## Must-have features

1. **Setup question and setting** (D1). Counter-only skips the tables step and creates the Counter QR automatically.
2. **Counter QR** (D2). One per outlet, downloaded and printed like a table QR. Scanning opens the menu in counter mode.
3. **One order, one session** (D3).
4. **Small daily token** (D4, D5). Allocated at order time, skipping tokens that are still active.
5. **Customer ordering through the QR.** Google sign-in as today, phone optional (D9). The confirmation screen shows the token in very large type. The customer's own order page shows only *Being made*, then *Ready*, using the existing tracking page.
6. **Staff Quick Order** (D8). Staff tap items and place the order. The name is optional. The screen then shows the token in very large type and returns to the menu.
7. **Counter board** (D6). Two lists:
   - *Making*: new orders, one button, **Ready**.
   - *Ready*: one button, **Collected**.

   Each card shows the token (large), the name if there is one, the items and the total. It updates live.
8. **No payment gate** (D7). Orders go straight to the board. **Collected** records the order as paid.
9. **Table-only things hidden in counter mode**: the table label, Call waiter and Request bill.
10. **One open order per person for QR orders** (D10).
11. **Tenant isolation.** Every new endpoint, Server Action and service function goes into the tenant-isolation registry with a cross-tenant negative test.

## Data changes to expect

- A kind for tables (`table` or `counter`).
- A marker on sessions that lets many counter sessions be live for one counter row, while table rows keep the one-live-session rule.
- A display token column on orders, with its own allocation per outlet and business day.
- `session_participants` phone columns become nullable.
- A walk-up participant for staff-created orders, because `orders.participantId` is required.

## Not in this scope

Postponed until the first outlet has used the basics:

- "Track my token" lookup page for customers
- A Ready board display for a spare screen
- UPI pay-now from the customer's phone
- Web push when an order is ready
- A personal QR for each order
- Staff accepting an order before it is made
- An unpaid report
- Sound alerts for new orders

## Assumptions and open points

- **Collected means paid.** Built (A105): it records one payment with method "other" through the normal bill, so the invoice number and the reports work. The cash or UPI split is not asked.
- **Token ceiling.** 999 a day is assumed to be far above any real day for these outlets. If an outlet wraps in normal use, lower the display range or add a letter prefix.
- **Prank orders.** D10 and the Google sign-in are the only guards. If it becomes a problem, add the optional "staff accept first" step, which the existing confirmation setting already supports.
- **Customers who did not scan** get no phone view of their order. They rely on the staff calling the token.
