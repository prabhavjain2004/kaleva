# HLD — Phase 4: Public site and customer ordering

**What this phase decides:** the public surfaces, what a QR scan proves, customer identity, the shared table session ("room") and how orders are created. **Depends on:** Phases 2 and 3. Requirements: `PRD_4.*` in [../prd.md](../prd.md).

IDs: `HLD_4.T.S`. Related: `Tech_4.*`, `UX_4.*`. Index: [README.md](./README.md).

---

## HLD_4.1 — Surfaces and addresses

### HLD_4.1.1 — Five surfaces [Decided]
| Surface | Address | Who |
|---|---|---|
| Landing page | `/` | Everyone |
| Restaurant page | `/<handle>` and `/<handle>/<outlet>` | Everyone |
| Table entry | `/t/<token>` | Customers at a table |
| Staff app | `/app` | Restaurant staff |
| Super Admin console | `/platform` | NexGen FC |

### HLD_4.1.2 — Handles live at the top level [Decided]
Restaurant pages sit directly under the domain, so `domain/HOTELDEEPALI` works as the owner expects. Product routes are reserved so handles cannot clash with them.

---

## HLD_4.2 — Landing page

### HLD_4.2.1 — Purpose [Decided]
The landing page explains what Kaleva is and how it works, and is the place restaurant staff sign in. Customers do not sign in there.

### HLD_4.2.2 — Contents [Proposed]
What Kaleva does, how a customer order flows from QR to kitchen to bill, features for restaurants and chains, plans (once they exist), common questions, and a clear sign-in link and a "create your restaurant" action.

---

## HLD_4.3 — Restaurant public page

### HLD_4.3.1 — Free to view [Decided]
Anyone can view a restaurant page and its menu without signing in or paying anything.

### HLD_4.3.2 — Marketing for the restaurant [Decided]
The page shows the restaurant's name, branding, hours, address, contact details, its famous dishes and the full menu, so it works as the restaurant's own page on the web.

### HLD_4.3.3 — Ordering only through a table QR [Decided]
The page has a "Scan table QR to order" button. Ordering starts only after a table QR code is scanned, whether by that button or by the phone's own camera.

### HLD_4.3.4 — Findable [Decided]
Pages can be found by search engines, and the owner can hide a page.

---

## HLD_4.4 — QR entry

### HLD_4.4.1 — What a scan proves [Decided]
A scan proves only that someone has the table's code. It is not treated as proof of identity, which is why staff confirmation (when on) and customer details exist.

### HLD_4.4.2 — Quiet failure [Decided]
Invalid, revoked and unknown codes all show the same neutral page, so nobody can probe which codes exist.

---

## HLD_4.5 — Customer identity

### HLD_4.5.1 — Browse free, order with details [Decided]
Viewing needs nothing. Placing the first order of a visit needs a Google sign-in (the name and a confirmed email come from it) and a mobile number. Customers sign in in their own realm, separate from staff (`Tech_4.5.6`).

### HLD_4.5.2 — OTP is future scope [Future scope]
The target is to verify the phone number with a one-time code before the first order. That is **not built now**. The flow is designed so verification can be switched on later without changing ordering.

### HLD_4.5.3 — Unverified until then [Decided]
Until verification exists, the phone is stored as an unverified contact detail on the session participant. It is never used to recognise or merge customers across visits. The Google account is what ties a returning customer together, and it remembers their (encrypted, unverified) number so they are not asked again.

### HLD_4.5.4 — Privacy [Decided]
Phone numbers are encrypted, masked for staff by default, hidden from other participants and kept out of logs. Marketing consent is separate and off by default.

### HLD_4.5.5 — Customers belong to the restaurant [Decided]
Customer details are visible only to the restaurant that took the order.

---

## HLD_4.6 — Table sessions

### HLD_4.6.1 — A shared room per table [Decided]
Internally each occupied table is a shared room. Customers are never told this.

### HLD_4.6.2 — Starts with the first order [Decided]
Scanning and browsing create nothing. The first submitted order opens the session. Anyone who scans the same table's QR while it is open joins the same session, and all orders go on one bill.

### HLD_4.6.3 — One live session per table [Decided]
The database itself prevents two live sessions on one table.

### HLD_4.6.4 — Ends with payment or staff action [Decided]
The session ends when the bill is fully paid or when authorised staff close it. It is never closed automatically for being old. A closed session is kept, view-only, and the table is free again.

### HLD_4.6.5 — Bill request blocks ordering [Decided]
Requesting the bill stops new orders. Authorised staff can unlock ordering.

---

## HLD_4.7 — Order creation

### HLD_4.7.1 — All or nothing [Decided]
An order, its lines, its first status and its events are created in one transaction.

### HLD_4.7.2 — Repeat-safe [Decided]
A retried submission never creates a second order.

### HLD_4.7.3 — Order numbers [Proposed]
Short numbers, per outlet and business day, easy to say out loud, with a unique internal identifier behind them.

### HLD_4.7.4 — Initial status follows the outlet setting [Decided]
If staff confirmation is on the order starts pending. If off, it starts accepted. The setting in force at creation is remembered on the order.

---

## HLD_4.8 — Customer tracking

### HLD_4.8.1 — What a customer sees [Decided]
Everyone in a session sees the session's orders and their progress, with other people shown by name only. Nobody can see another table's orders.

### HLD_4.8.2 — Service actions [Decided]
From the same page a customer can call the waiter and request the bill.
