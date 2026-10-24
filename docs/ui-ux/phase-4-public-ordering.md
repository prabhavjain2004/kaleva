# UX — Phase 4: Public site and customer ordering

IDs: `UX_4.T.S`. Related: `PRD_4.*`, `HLD_4.*`, `Tech_4.*`. Index: [README.md](./README.md).

**What this phase delivers:** the public landing page, each restaurant's own page, the QR scan flow, the customer details step, the table menu, cart and checkout, and order tracking.
**Depends on:** Phases 0 to 3.

Customer surfaces use the spacious mood: design dials variance 3, motion 3, density 3 (`UX_0.1.5`). Restaurant pages and the table menu apply the restaurant's theme preset and accent (`UX_0.6.5`). The landing page uses the Kaleva identity.

---

## UX_4.1 — Site map and navigation

### UX_4.1.1 — Map [Decided]
| Surface | Address | Main job |
|---|---|---|
| Landing page | `/` | Explain Kaleva, sign in, start |
| Restaurant page | `/<handle>` | Show the restaurant and its menu |
| Outlet page | `/<handle>/<outlet>` | Same, for one outlet |
| Table menu | `/t/<token>` | Order from a table |
| Receipt | `/r/<token>` | Show the paid bill |

### UX_4.1.2 — Rules [Decided]
No customer account screens and no customer sign-in page of its own. The customer's only identity step is "Continue with Google" and a mobile number, asked in sheets at checkout (`UX_4.5`).

## UX_4.2 — Landing page

### UX_4.2.1 — Concept and sections [Proposed]
Goal: a restaurant owner understands in ten seconds what Kaleva does, and a staff member finds sign-in without searching.
```
+--------------------------------------------------------------+
| Kaleva                                  Features   [Sign in] |
|--------------------------------------------------------------|
|  Your guests order from their phones.                         |
|  Your kitchen gets the ticket.                [Create your    |
|                                                restaurant]    |
|                                         +---------+          |
|     (animated demo: phone scans a      |  ticket  |          |
|      table, order appears as a ticket) |  slip    |          |
|                                         +---------+          |
|--------------------------------------------------------------|
| How it works:  Scan  ->  Order  ->  Kitchen  ->  Bill         |
| For one outlet or a chain                                     |
| What you get: ordering, kitchen screens, billing, reports     |
| Questions people ask                                          |
| Footer: Privacy · Terms · Contact                             |
+--------------------------------------------------------------+
```
Sections: hero, how it works (four steps), features grouped by who benefits (diners, kitchen, owners), one block for chains, questions, footer. Plans appear only once they exist.

### UX_4.2.2 — The one animated moment [Proposed]
The hero demo plays once on load: a phone scans a table code, an order is placed and a ticket slip prints into a kitchen rail. It uses the `TicketSlip` motif. It stops after one run, has a replay button, and shows a still image when reduced motion is on.

### UX_4.2.3 — Sign-in entry [Decided]
"Sign in" is always visible in the header, including on mobile. It goes to the staff sign-in. There is no customer sign-in here.

### UX_4.2.4 — Voice [Decided]
Headlines speak to the restaurant owner in plain words. Avoid slogans and superlatives. Use concrete things: "Guests scan, order and pay at the table. Your team sees every order the moment it lands."

### UX_4.2.5 — Performance and accessibility [Decided]
Static page, optimised images, no layout shift. Headings in order, links with clear names, contrast at least 4.5:1, works at 375 px.

## UX_4.3 — Restaurant public page

### UX_4.3.1 — Layout (phone first) [Decided]
```
+------------------------------+
| [cover image]                |
|  (logo)  Hotel Deepali       |
|  North Indian · Open now     |
|  Closes 11:00 pm  · Indiranagar|
|------------------------------|
| Famous here                  |
|  [dish] [dish] [dish] ->     |
|------------------------------|
| [Search the menu]  (o) Veg   |
| Starters | Mains | Breads |..| (sticky)
|  Paneer Tikka        Rs 320  |
|  ...                         |
|------------------------------|
| Hours · Address · Call       |
|==============================|
| [ Scan table QR to order ]   | (sticky bar)
+------------------------------+
```
- Cover image and logo use the restaurant's branding, with a safe fallback when missing.
- "Open now" or "Closed" is shown from real hours, with the next opening time when closed.
- "Famous here" is a horizontally scrolling row of the owner's featured dishes. It is not an auto-playing carousel.
- Sticky category chips follow scrolling. A search box and a veg-only filter sit above the menu.
- Menu items show photo, name, dietary mark, short description and price. Sold-out items are dimmed with a "Sold out" label.
- Prices follow the outlet's tax setting with a small label: "Prices include tax" or "Tax added at billing".
- A sticky bottom bar holds the primary action: **Scan table QR to order**.
- Desktop: a centred column up to 720 px, with hours and address in a side column.

### UX_4.3.2 — Several outlets [Decided]
The brand page shows an outlet list near the top: name, area, open or closed, "View menu". Each outlet page uses the layout above for that outlet.

### UX_4.3.3 — Scan screen [Decided]
- Opens as a full-screen layer with a camera view and a square guide frame, text "Point your camera at the QR code on your table", and a "Close" button.
- Before the browser asks for camera access, a short pre-prompt explains why: "Kaleva needs your camera to scan the table code. Nothing is recorded."
- States: asking for permission, scanning, found (a brief confirmation then the table menu opens), camera blocked ("Camera access is off. Open your phone's camera app and scan the code on your table."), no camera, not a Kaleva code ("That code is not for this restaurant. Scan the code on your table.").
- Uses the `ScanViewfinder` component. Camera access is requested only after the customer taps the button.

### UX_4.3.4 — Hidden or missing page [Decided]
A page that is off or does not exist shows "We could not find that restaurant." with a link to the landing page.

### UX_4.3.5 — Theming [Decided]
The restaurant's preset and accent colour set the heading font, accent surfaces and buttons. Text colour and contrast are always computed so the page stays readable. Kaleva branding is small and in the footer ("Powered by Kaleva").

## UX_4.4 — Table entry

### UX_4.4.1 — First screen [Decided]
The table menu looks like the restaurant page without the hours block. At the top: restaurant name and "Table 7". A single line reads "You can order from here" so people know ordering is on.

### UX_4.4.2 — Ordering closed [Decided]
When the outlet is closed or ordering is off: "Ordering is closed right now. You can still look at the menu." The cart controls are hidden.

### UX_4.4.3 — Invalid code [Decided]
One neutral page for every bad code: "This QR code is not working. Please ask a member of staff for help."

## UX_4.5 — Customer details

### UX_4.5.1 — When it appears [Decided]
After the customer taps "Place order" for the first time in a visit, a bottom sheet asks them to sign in with Google (`UX_4.5.5`), then a second sheet asks for the mobile number. Browsing and building a cart never ask for anything.

### UX_4.5.2 — Sheet design [Decided]
After Google, heading "Your mobile number" and "Ordering as <name>"; the name field is not shown. If the customer gave a number on an earlier visit, no sheet is shown and the order goes straight through. Without Google configured the sheet is the older one below.
Heading "Who is ordering?". Fields: Your name, Mobile number (with a fixed "+91" prefix). A line of small text: "We use your number so the restaurant can reach you about this order." A link to the privacy notice. Button: "Continue". Marketing is not mentioned and there is no pre-ticked box.
Input rules: `inputmode="tel"` for the phone, `autocomplete="name"` and `tel-national`, 16 px text to avoid zoom, errors next to the field ("Enter a 10-digit mobile number").

### UX_4.5.5 — Sign in sheet [Decided]
Heading "Sign in to place your order", one line ("Use your Google account so the restaurant knows who is ordering. Your order is saved and waiting for you."), one "Continue with Google" button and the privacy link. Google is the only way. The cart is kept in the browser; when the customer returns from Google the menu reopens the cart so the next tap places the order.

### UX_4.5.3 — Returning within the same visit [Decided]
Once entered, the details are remembered for that table visit. Later orders do not ask again.

### UX_4.5.4 — Code entry screen [Future scope]
When OTP is switched on, after "Continue" a screen shows "Enter the 6-digit code we sent to +91 98xxxxx210". Six `OtpInput` boxes with `inputmode="numeric"` and `autocomplete="one-time-code"`, a "Resend code" button with a 30-second countdown, "Change number" link, and clear errors ("That code is not right. 2 tries left."). Not built now. The sheet in `UX_4.5.2` is the only step shipped.

## UX_4.6 — Joining a table that already has an order

### UX_4.6.1 — Feedback [Decided]
When someone joins a table where others have ordered, a small line near the top reads "Table 7 · 2 people ordering". Their cart is their own. The orders list shows everyone's orders with names. No word like "session" or "room" appears.

### UX_4.6.2 — Bill requested [Decided]
If the bill has been requested, the menu shows "The bill has been requested. Ordering is paused. Ask your server if you want to add something." Cart controls are disabled.

## UX_4.7 — Cart and checkout

### UX_4.7.1 — Adding an item [Decided]
Tapping an item with choices opens a bottom sheet: photo, name, price, required choices first (with "Required" tags and the rule "Choose 1"), optional extras, a note field ("Special instructions", 140 characters), a `QtyStepper` and a button "Add to order · Rs 340". Items without choices have a direct "Add" button that becomes a stepper.

### UX_4.7.2 — Cart bar [Decided]
After adding, a sticky bar appears: "2 items · Rs 640   View order". Tapping opens the cart sheet.

### UX_4.7.3 — Cart sheet [Decided]
Lists items with choices, quantity steppers and a remove option, then a summary: subtotal, service charge (if any), taxes (when not included), total. A small line "Taxes included" or "Taxes added at billing" follows the outlet setting. Button: **Place order**.

### UX_4.7.4 — Errors from the server [Decided]
If something changed while the customer was browsing, a message sits on the affected line: "Paneer Tikka is sold out. Remove it to continue." The cart is never silently altered. If the price changed: "The price changed from Rs 300 to Rs 320." with "Keep" and "Remove".

### UX_4.7.5 — Double taps [Decided]
After tapping "Place order" the button becomes "Placing your order…" and is disabled until the result arrives. A weak connection shows "Still trying…" and never creates a duplicate.

### UX_4.7.6 — Order sent screen [Decided]
Uses the `TicketSlip` motif: the order number in monospace, table name, time and the items. The heading depends on the outlet setting:
- Confirmation on: **"Sent to the restaurant"** and "Waiting for the restaurant to confirm your order."
- Confirmation off: **"Order received"** and "Your order is going to the kitchen."
A "Add more items" button and a "Call waiter" button follow.

## UX_4.8 — Order tracking

### UX_4.8.1 — Status words [Decided]
| Internal | Customer sees |
|---|---|
| `pending_confirmation` | Waiting for the restaurant |
| `confirmed` | Confirmed |
| `in_preparation` | In the kitchen |
| `ready` | Ready |
| `served` | Served |
| `rejected` | Declined, with the reason when given |
| `cancelled` | Cancelled |

### UX_4.8.2 — Screen [Decided]
A list of orders for the table, newest first, each as a `TicketSlip` with status chip (word, icon, colour), order number, items and time. Orders from other people at the table show their name. A persistent action row: **Add more items**, **Call waiter**, **Request bill**.

### UX_4.8.3 — Waiting too long [Decided]
If an order has waited past the manager-alert time, the screen adds "This is taking longer than usual. We have let the team know." It never hides the order.

### UX_4.8.4 — Calling the waiter [Decided]
Tapping "Call waiter" shows "Waiter called. Someone will be with you shortly." and then a small "Called 2 minutes ago" state. A second tap does nothing until the first is handled.

### UX_4.8.5 — Requesting the bill [Decided]
A confirmation dialog: "Request the bill for the whole table? Ordering will pause until the bill is settled." Buttons: "Request bill" and "Keep ordering". Afterwards: "Bill requested. A team member is on the way."

### UX_4.8.6 — After payment [Decided]
When the table is settled the screen becomes a thank-you: "Thank you for dining at {restaurant}." with a "View receipt" button and the restaurant's page link. The receipt link expires and is not indexed.

### UX_4.8.7 — Connection problems [Decided]
A `ConnectionBanner` appears when offline: "You are offline. Your order is safe. We will update when you are back." Order status keeps refreshing quietly when the connection returns.
