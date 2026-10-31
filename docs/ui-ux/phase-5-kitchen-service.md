# UX — Phase 5: Confirmation, kitchen and service

IDs: `UX_5.T.S`. Related: `PRD_5.*`, `HLD_5.*`, `Tech_5.*`. Index: [README.md](./README.md).

**What this phase delivers:** the pending-orders inbox, kitchen and station boards, waiter and manager views, the table board and the connection and alert behaviour that keeps them trustworthy.
**Depends on:** Phase 4.

Staff floor screens use the dense mood with large touch targets: dials variance 2, motion 2, density 8 for tables and lists, but **kitchen and waiter screens use 48 px targets and large type**, because they are read from a distance. Kitchen defaults to dark mode (`UX_0.6.12`).

---

## UX_5.1 — Order status presentation

### UX_5.1.1 — Status chips [Decided]
Every order and ticket shows a `StatusChip` with word, icon and colour (`UX_0.6.7`). Late items add a red clock chip with the minutes. Colour is never the only signal.

### UX_5.1.2 — Setting-aware views [Decided]
When "Staff confirm orders" is off, the pending inbox is hidden from navigation and orders appear directly on the kitchen board. The history of an order shows "Accepted automatically".

## UX_5.2 — Pending-orders inbox

### UX_5.2.1 — Layout [Decided]
```
+---------------------------------------------------------------+
| Waiting for confirmation (3)              Sound on  [ Start ] |
|---------------------------------------------------------------|
| /\/\/\/\/\/\/\/\/\/\/\/\/\/\/\/\/\/\/\/\  <- ticket notch     |
|  #042   Table 7   Asha          2 min ago                     |
|  2 x Paneer Tikka (Full)                                       |
|  1 x Butter Naan  - "less butter"                              |
|           [ Decline ]  [ Edit ]  [ Confirm order ]            |
+---------------------------------------------------------------+
```
- A list of `TicketSlip` cards, oldest first, each showing number, table, customer name, age, items with notes.
- Primary action **Confirm order**, secondary **Edit**, and **Decline** (opens a reason picker with a text option).
- A "Confirm all" action appears only when several orders are waiting and the person has permission.

### UX_5.2.2 — Alerts [Decided]
A new order plays a short sound and shows a badge on the navigation item. Browsers block sound until the person interacts, so the screen asks them to tap **Start** at the beginning of a shift. A visible "Sound off" state is shown when audio is not unlocked.

### UX_5.2.3 — Age warnings [Decided]
After a minute the age text becomes amber, after the manager-alert time it becomes red with a clock chip.

### UX_5.2.4 — Edit before confirm [Proposed]
The Edit screen lists the order lines with stepper, remove, and "Replace with…" using the menu search. A note to the customer field ("We replaced Paneer Tikka because it is sold out"). Saving confirms the order and tells the customer.

### UX_5.2.5 — Decline reasons [Decided]
A short list (Item unavailable, Kitchen closed, Table problem, Other) plus an optional note. The customer sees "Declined" with the reason.

### UX_5.2.6 — Orders screen [Decided]
The Orders screen is the outlet's whole day of orders, not only the inbox. Tabs double as the day's counts (Open, Waiting, In the kitchen, Ready to serve, Served, Cancelled). A search finds an order by number, token, table, guest or dish, and an order-type filter splits dine-in, walk-up and takeaway. Orders waiting for confirmation come first with Confirm, Edit and Decline (`UX_5.2.1`); open orders show a progress bar, the counters that make them and **Mark served** or **Cancel order** (`UX_5.7.1`) to people who may; finished and cancelled orders stay readable with the reason. When confirmation is automatic the screen still lists every order and links to the kitchen board, with the note "Orders are confirmed automatically". A failed action shows its message instead of failing silently.

## UX_5.3 — Kitchen and station board

### UX_5.3.1 — Layout [Decided]
Tablet landscape (1024 by 768) is the reference size. Columns left to right: **New**, **In the kitchen**, **Ready**.
```
+-----------------+-------------------+------------------+
| New (4)         | In the kitchen (3)| Ready (2)        |
| #042 T7  2:10   | #039 T3  8:45  !  | #037 T1          |
| 2 Paneer Tikka  | 1 Dal Makhani     | 2 Butter Naan    |
| 1 Naan "light.."| 2 Jeera Rice      |                  |
| [ Start ]       | [ Mark ready ]    | [ Served ]       |
+-----------------+-------------------+------------------+
```
- Large ticket cards with order number in monospace, table, `TimerChip`, items and notes in 20 px or larger.
- One primary button per card for the next step.
- A station picker at the top for people with several stations. A single-station person sees only theirs.
- Late tickets move to the top of their column and turn red with an icon.

### UX_5.3.2 — Interaction [Decided]
Tap a card's button to move it forward. No confirmation dialogs for forward moves. An undo toast for 5 seconds after any move. Tap a card to open details (customer note, full item list, history).

### UX_5.3.3 — Keep-awake and sound [Decided]
The board requests the screen to stay awake. A "Start shift" tap unlocks sound. New tickets play a short tone. A banner offers to enable both if blocked.

### UX_5.3.4 — Partial progress [Decided]
Orders with several stations show small chips on each ticket: "Bar: ready", "Kitchen: in progress", so a station sees the whole order status without leaving its board.

## UX_5.4 — Waiter and manager views

### UX_5.4.1 — Waiter home [Decided]
A top strip of alerts (calls, bill requests, orders waiting) and below it a grid of tables with status chips. Tapping a table opens its detail: orders, bill state, "Mark served", "Acknowledge call". Targets are at least 48 px.

### UX_5.4.2 — Manager overview [Decided]
One screen with counts (waiting, in the kitchen, late, bills requested), an exceptions list (orders that could not be routed, stuck pending orders, stale sessions) and the table board. Exceptions appear first and say what to do.

### UX_5.4.3 — Desktop keyboard help [Proposed]
On desktop, shortcuts for the inbox: `C` confirm the focused order, `D` decline, arrow keys to move between cards. A "?" shows the list.

## UX_5.5 — Connection and freshness

### UX_5.5.1 — ConnectionBanner [Decided]
A slim bar at the top of every live screen: green "Live" hides after two seconds, amber "Reconnecting…" stays, red "Offline. Showing the last information at 7:42 pm" stays. When offline, actions that need the server are disabled with a reason.

### UX_5.5.2 — Resync feedback [Decided]
When the connection returns, the list refreshes quietly and any new items briefly highlight.

## UX_5.6 — Waiter calls and bill requests

### UX_5.6.1 — Alerts [Decided]
A call or bill request appears in the waiter strip with the table name and age, and as a badge. Acknowledging it marks it "On the way". Marking it done removes it.

### UX_5.6.2 — Bill request effects [Decided]
A table with a requested bill shows a "Bill requested" chip and a "Unlock ordering" action for people with permission, with a short explanation.

## UX_5.7 — Cancellation and exceptions

### UX_5.7.1 — Cancel dialog [Proposed]
The dialog states the consequence: "This order has not started in the kitchen. Cancelling removes it from all counters." After preparation starts: "The kitchen has started this order. Cancelling marks it as wasted." Reason required.

### UX_5.7.2 — Unrouted items [Decided]
An exception card says "Cannot send {item} to a counter" with a button to choose a counter.

## UX_5.8 — Table board, transfer and close

### UX_5.8.1 — Table board [Decided]
A grid grouped by area. Each table card shows label, status (Free, Ordering, Bill requested), number of open orders, the oldest wait time and a request indicator. Free tables are visually quiet.

### UX_5.8.2 — Transfer [Decided]
"Move to another table" opens a picker of free tables only. Confirmation text: "Move everything from Table 7 to Table 12?"

### UX_5.8.3 — Manual close [Decided]
A dialog titled "Close this table" shows the unpaid amount in red, asks for a reason (Walked out, Complimentary, Entered by mistake, Other) and states: "This table will be freed and the unpaid amount will be recorded."
