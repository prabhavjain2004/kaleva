# UX — Phase 8: Platform admin and subscriptions

IDs: `UX_8.T.S`. Related: `PRD_8.*`, `HLD_8.*`, `Tech_8.*`. Index: [README.md](./README.md).

**What this phase delivers:** the Super Admin console, the restaurant's plan and billing pages, usage meters, upgrade and suspension messaging, and online payment screens.
**Depends on:** Phases 1 and 6.

---

## UX_8.1 — Super Admin console

### UX_8.1.1 — Look [Proposed]
Denser than the restaurant app, same tokens, a distinct accent (Turmeric on dark) and a permanent "Platform" label in the header so it is never confused with a restaurant account. Wide tables, keyboard navigation and strong filters.

### UX_8.1.2 — Screens [Decided]
Tenant directory (search, status filter), tenant detail (plan, status, usage, recent audit), plans and prices, feature flags with per-restaurant overrides, platform health, audit and security events.

### UX_8.1.4 — Console pages [Decided]
The console has seven pages in one menu that scrolls sideways on a phone and marks the current page: **Overview**, **Restaurants**, **Plans**, **Feature flags**, **Activity**, **Admins** and **System config**.
- **Overview** shows restaurants (active, suspended, leaving), new sign-ups, monthly recurring revenue from paying subscriptions, orders this month, what needs attention (payment overdue, trials ending within seven days, open support access) and recent platform activity. Every number comes from tables the platform may read across restaurants. A restaurant's own orders, menu and guests are never shown here.
- **Restaurants** searches by name and filters by status and subscription, and shows plan, payment state and orders against the plan limit. A restaurant page shows its subscription, usage against limits, overrides, invoices and the platform's own history for it, with Change plan, Extend trial (a live trial only, up to 60 days), Suspend or Reactivate, and Open access. Each needs a written reason.
- **Activity** lists what the platform team did, filterable by kind of action.
- **Admins** adds a Super Admin, turns an account off or on (which signs it out at once), ends someone's sign-ins and changes your own password. Nobody can turn off their own account and the last active admin cannot be turned off.
- **System config** holds the AI provider for menu reading and an announcement shown at the top of every restaurant's staff app.

### UX_8.1.3 — Dangerous actions [Decided]
Suspend, reactivate and access-tenant-data each open a dialog that names the restaurant, the effect and requires a reason. Destructive buttons use the red style and a typed confirmation of the restaurant name for suspension.

## UX_8.2 — Plan and billing page (restaurant)

### UX_8.2.1 — Layout [Proposed]
Current plan and status at the top, usage meters beneath (outlets, team members, orders this month) with plain text next to the bar ("3 of 5 outlets"), invoices list, payment method, and "Change plan".

### UX_8.2.2 — Upgrade prompts [Decided]
When a limit is reached, the blocked action explains why and offers the next step: "Your plan includes 3 outlets. Upgrade to add another." Never a silent failure. Orders already in progress are never interrupted by a limit.

## UX_8.3 — Subscription states

### UX_8.3.1 — Messages [Decided]
| State | What staff see |
|---|---|
| Trial | "Trial ends on {date}. Choose a plan to keep going." |
| Past due | "Your last payment did not go through. Update your payment method by {date}." |
| Grace | Banner on every screen with the date service will pause |
| Suspended | "Your account is paused. Open tables can still be billed and closed. Update billing to take new orders." |
| Cancelled or expired | Read-only access to history and a clear way to restart |
Banners sit at the top of the shell, are dismissible only for informational states, and link to the billing page.

## UX_8.4 — Online payments

### UX_8.4.1 — Customer payment screen [Decided]
Shown from the bill-requested page when online payment is on: amount due, a clear "Pay Rs 842" button and the payment methods the provider offers. After paying: "Payment received" only when the verified confirmation arrives, otherwise "Confirming your payment…" with a retry hint.

### UX_8.4.2 — Cashier view [Decided]
The bill shows online payments with a provider tag and reference, next to manual ones. A pending online payment is shown as "Confirming" and does not count as paid.

## UX_8.6 — Tenant lifecycle

### UX_8.6.1 — Export and deletion [Proposed]
In settings, an "Export your data" action and a "Delete this restaurant" flow that explains the grace period, what is kept for legal reasons, and requires the Owner to type the restaurant name.
