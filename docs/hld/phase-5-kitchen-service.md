# HLD — Phase 5: Confirmation, kitchen and service

**What this phase decides:** the order lifecycle, the confirmation switch, tickets per station, dashboard behaviour and realtime rules. **Depends on:** Phase 4. Requirements: `PRD_5.*` in [../prd.md](../prd.md).

IDs: `HLD_5.T.S`. Related: `Tech_5.*`, `UX_5.*`. Index: [README.md](./README.md).

---

## HLD_5.1 — Order lifecycle

### HLD_5.1.1 — States [Decided]
`pending_confirmation → confirmed → in_preparation → ready → served → settled`, with `rejected` (only from pending) and `cancelled`.

### HLD_5.1.2 — Explicit transitions [Decided]
Only listed transitions are allowed. Every sensitive transition records who, when and why.

### HLD_5.1.3 — Confirmation switch [Decided]
With the switch on, customer orders wait for staff. With it off, they are accepted automatically and the history says so. See `HLD_2.2.1`.

### HLD_5.1.4 — Waiting too long [Decided]
A pending order that nobody handles within the outlet's timeout is escalated to the manager. The customer sees honest wording, not a silent wait.

---

## HLD_5.2 — Pending inbox

### HLD_5.2.1 — Actions [Decided]
Staff confirm, reject with a reason, or edit and then confirm.

### HLD_5.2.2 — Editing before confirm [Proposed]
Staff may change an order before confirming it, for example to swap a sold-out item. The customer is told. The original is kept.

---

## HLD_5.3 — Tickets

### HLD_5.3.1 — One ticket per station [Decided]
An order produces one ticket for each station involved. Tickets are created when the order is confirmed.

### HLD_5.3.2 — Order is ready only when all tickets are [Decided]
Finishing one station never marks the whole order ready while other required tickets are unfinished.

### HLD_5.3.3 — Exceptions are visible [Decided]
A line that cannot be routed, or a failed ticket, appears in a manager queue. Nothing fails silently.

---

## HLD_5.4 — Dashboards

### HLD_5.4.1 — Screens follow permissions [Decided]
There is no "kitchen role" or "waiter role" in the interface. Menus and home screens come from the permissions a person holds.

### HLD_5.4.2 — Built for the floor [Proposed]
Kitchen and waiter screens are designed for tablets and phones used in a busy room: large targets, strong status cues, sound alerts and screens that stay awake.

---

## HLD_5.5 — Realtime

### HLD_5.5.1 — Signals, not data [Decided]
Realtime messages say that something changed. Screens then fetch the truth from the database.

### HLD_5.5.2 — Always recoverable [Decided]
Screens refetch on reconnect and fall back to polling, so a dropped connection never leaves a stale kitchen board.

### HLD_5.5.3 — Authorised channels [Decided]
Staff and customers can listen only to channels their access allows.

### HLD_5.5.4 — Replaceable provider [Proposed]
The realtime provider sits behind an interface so it can be changed.

---

## HLD_5.6 — Service requests

### HLD_5.6.1 — Calls and bill requests [Decided]
Customers can call the waiter and request the bill. Duplicate requests are folded into one.

### HLD_5.6.2 — Notifications never block orders [Decided]
Alerts and emails are sent after the order is safely recorded.

---

## HLD_5.7 — Cancellation

### HLD_5.7.1 — Cutoff [Proposed]
Orders can be cancelled by staff with the cancel permission until preparation starts. After that, only staff with the void permission can cancel, with a reason, and the order is flagged as waste.

---

## HLD_5.8 — Table board and session control

### HLD_5.8.1 — Board [Decided]
A live view of every table: whether it has a session, open orders, how long the oldest order has waited, bill state and service requests.

### HLD_5.8.2 — Transfer [Decided]
Staff with permission can move a session to a free table. History and records are preserved.

### HLD_5.8.3 — Manual close [Decided]
Authorised staff can close a session with a reason, for example a walk-out. The unpaid amount is recorded so reports show it.
