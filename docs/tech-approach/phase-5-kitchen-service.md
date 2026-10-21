# Tech Approach — Phase 5: Confirmation, kitchen and service

**What this phase delivers:** the order lifecycle, staff confirmation, station tickets, dashboards, realtime and table control. **Depends on:** Phase 4. Requirements: `PRD_5.*` in [../prd.md](../prd.md).

IDs: `Tech_5.T.S`. Related: `HLD_5.*`, `UX_5.*`. Index: [README.md](./README.md).

---

## Tech_5.1 — Order state machine and confirmation switch

### Tech_5.1.1 — Transitions
- A constant map of allowed transitions: `pending_confirmation → confirmed → in_preparation → ready → served → settled`, plus `rejected` (from pending only) and `cancelled`.
- `transitionOrder(tx, orderId, event, actor, reason?)` locks the order row (`SELECT ... FOR UPDATE`), checks the current status, writes status history and returns the new state. An illegal event throws.

### Tech_5.1.2 — Auto-accept path [Decided]
- When the branch's confirmation setting is off, the order is created directly in `confirmed`. The history records the acceptance as performed by `system:auto_accept`, and the tickets are created in the same transaction.

### Tech_5.1.3 — Setting snapshot
- The order stores the confirmation mode in force when it was created. Turning the setting on or off later never reroutes an order already in flight.

### Tech_5.1.4 — Confirmation timeout
- When an order starts as `pending_confirmation`, a delayed Inngest event fires after the branch's timeout. If the order is still pending it raises an escalation to the manager. A transition away from pending cancels the effect.

---

## Tech_5.2 — Pending-orders inbox

### Tech_5.2.1 — Inbox
- A query for pending orders by branch, oldest first, with table, participant name and age. Actions: confirm, reject with a reason, edit then confirm.

### Tech_5.2.2 — Edit before confirm [Proposed]
- Editing re-runs `priceCart` on the changed lines, stores the original lines in `order_revisions`, updates the order and notifies the customer through the tracking page.

### Tech_5.2.3 — Confirm transaction
- Lock the order, transition to `confirmed`, create tickets (see `Tech_5.3.1`), emit `order.confirmed`. All in one transaction.

---

## Tech_5.3 — Tickets and station routing

### Tech_5.3.1 — Tables
- `preparation_tickets` (order, station, `status`, times) with a unique constraint on order and station, which makes ticket creation safe to repeat. `ticket_items` snapshot the lines for that station. `ticket_status_history` records every change.

### Tech_5.3.2 — Routing
- Group the order's lines by `station_key`, map each key to the branch's station, fall back to the default station. A line that cannot be routed goes to the manager's exception queue.

### Tech_5.3.3 — Ticket transitions
- `queued → accepted → preparing → ready`, plus `cancelled`. After every ticket update, in the same transaction and with the order locked, the order becomes `ready` only if all of its tickets that are not cancelled are `ready`.

### Tech_5.3.4 — Authorisation
- Ticket actions require the ticket permission and, for station staff, the station in their assignment.

---

## Tech_5.4 — Boards and dashboards

### Tech_5.4.1 — Routes
- Under `/app/branch/[branch]/`: orders inbox, kitchen (station selector), waiter, manager overview, tables board. Navigation items are generated from the user's permissions.

### Tech_5.4.2 — Data
- Server components prefetch the first screen and hydrate TanStack Query. Realtime signals invalidate queries.

### Tech_5.4.3 — Kitchen display behaviour
- Screen Wake Lock so the display does not sleep. An audio alert for new tickets, enabled by a "Start" tap because browsers block sound until a user gesture. Elapsed timers are computed in the browser from server timestamps, corrected for clock offset.

### Tech_5.4.4 — Resilience
- Restaurants have unreliable internet, so every board shows connection state and falls back to polling (see `Tech_5.5.4`).

---

## Tech_5.5 — Realtime and outbox

### Tech_5.5.1 — Outbox table
- `outbox_events`: id, organisation, branch, type, payload, created time, processed time, attempts, next attempt time. Written in the same transaction as the state change.

### Tech_5.5.2 — Delivery
- After the transaction commits, `after()` tries to publish at once. A scheduled Inngest sweeper every minute processes unprocessed rows with `FOR UPDATE SKIP LOCKED` and exponential backoff. Consumers are idempotent by event id.

### Tech_5.5.3 — Ably channels
- The server publishes small "something changed" messages (type and ids, no personal data) to channels such as `org:{o}:branch:{b}:orders`, `org:{o}:branch:{b}:tickets:{stationId}` and `session:{sessionId}`.
- `/api/realtime/token` issues Ably tokens after authorisation. Staff capabilities follow permissions and branches. A participant token can subscribe only to its own `session:{id}` channel.

### Tech_5.5.4 — Resync
- On connect, reconnect and when the tab becomes visible, clients refetch. If realtime is disconnected, they poll every five to ten seconds and show a connection banner.

### Tech_5.5.5 — Abstraction
- A `Realtime` interface wraps Ably, so a different provider can replace it without touching callers.

---

## Tech_5.6 — Waiter calls, bill requests and notifications

### Tech_5.6.1 — Service requests
- `service_requests` (session, table, `type` = `call_waiter` or `request_bill`, `status` = `open`, `acknowledged`, `done`). Only one open request of a type per session, and requests are rate limited.

### Tech_5.6.2 — Bill request
- Requesting the bill moves the session to `bill_requested` in one transaction, which blocks new orders. An authorised staff member can unlock it, returning it to `open`.

### Tech_5.6.3 — Notifications
- In-app alerts arrive by realtime. A `notifications` table keeps history. Email to managers is optional and sent through the job queue (see `Tech_7.6`).

---

## Tech_5.7 — Cancellations and exceptions

### Tech_5.7.1 — Cancellation rules [Proposed]
- Before any ticket reaches `preparing`, staff with the cancel permission can cancel with a reason, and the tickets are cancelled with it. After preparation starts, only staff with the void permission can cancel, with a reason, and the order is flagged for wastage reporting.

### Tech_5.7.2 — Reassignment
- Staff with the reassign permission can move a ticket to another station. The change is recorded in ticket history.

### Tech_5.7.3 — Reasons
- Rejection and cancellation reasons come from a configurable list per organisation, with a free-text option.

---

## Tech_5.8 — Table board, transfer and manual close

### Tech_5.8.1 — Board query
- Aggregates by table: session status, number of open orders, age of the oldest pending order, bill state, open service requests.

### Tech_5.8.2 — Transfer
- In one transaction, moves a session to another table that has no live session, with an audit entry. The partial unique index prevents collisions. QR credentials and participant tokens are unaffected.

### Tech_5.8.3 — Manual close
- Requires the session-close permission and a reason. Records `staff_closed` and the unpaid amount at that moment in the session record, so reports can show it.
