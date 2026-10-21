# Tech Approach — Phase 8: Platform admin and subscriptions

**What this phase delivers:** the Super Admin console, plans and entitlements, subscription billing, online customer payments, usage limits and tenant lifecycle. **Depends on:** Phases 1 and 6. Requirements: `PRD_8.*` in [../prd.md](../prd.md).

IDs: `Tech_8.T.S`. Related: `HLD_8.*`, `UX_8.*`. Index: [README.md](./README.md).

---

## Tech_8.1 — Platform admin console

### Tech_8.1.1 — Console
- Routes under `/platform` for the tenant directory, status, usage and health, feature flags, audit and security events and tenant suspension. Access follows `Tech_1.6`.

### Tech_8.1.2 — Feature flags
- `feature_flags` (key, default, description) and `feature_flag_overrides` (organisation, key, value). A helper reads them with per-request memoisation. Used for staged rollouts such as customer phone verification.

---

## Tech_8.2 — Plans, subscriptions and entitlements

### Tech_8.2.1 — Tables
- `plans` (name, active, limits and features as structured data), `plan_prices`, `subscriptions` (organisation, plan, `status` = trial, active, past_due, grace, suspended, cancelled, expired; period dates), `entitlement_overrides`.

### Tech_8.2.2 — Enforcement
- `requireEntitlement(ctx, key)` and `checkLimit(ctx, key)` are called inside services (branches, staff accounts, order volume, modules). Hiding a button is never enforcement.

### Tech_8.2.3 — Configuration
- Plans are edited in the console and stored in the database. Pricing is never hardcoded.

---

## Tech_8.3 — Subscription billing and webhooks

### Tech_8.3.1 — Provider [Proposed]
- Razorpay Subscriptions is the candidate. Confirm that its recurring and UPI AutoPay capabilities fit before building. Wrap it in a `BillingProvider` interface.

### Tech_8.3.2 — Webhooks
- A Route Handler reads the raw body, verifies the signature, then records the event in `webhook_events` with a unique key on provider and event id. Processing runs as a job and is idempotent.

### Tech_8.3.3 — Dunning
- Failed payment moves `active → past_due → grace → suspended` on a schedule, with emails at each step.

### Tech_8.3.4 — Invoices for the service
- NexGen FC's own invoices for subscription fees, with GST handling reviewed by an accountant.

---

## Tech_8.4 — Online customer payments

### Tech_8.4.1 — Flow
- Create a provider order for the bill's amount due. The customer pays. A verified webhook records the payment. A redirect or success page never marks a bill paid.

### Tech_8.4.2 — Provider and accounts [Open]
- Whether each restaurant uses its own gateway credentials or Kaleva collects through a marketplace split is undecided (see `braindump.md`). The `PaymentProvider` interface (see `Tech_6.4.4`) hides the difference.

### Tech_8.4.3 — Reconciliation and refunds
- Provider settlements are matched to payment rows. Refunds go through the provider's API and create `refunds` rows.

---

## Tech_8.5 — Usage tracking and limits

### Tech_8.5.1 — Metrics
- `usage_records` (organisation, metric, period, value) updated from outbox events for branches, staff accounts and order volume.

### Tech_8.5.2 — Limits
- Soft limits warn and hard limits block at the service layer. Active orders and payments are never blocked mid-flow.

---

## Tech_8.6 — Tenant lifecycle

### Tech_8.6.1 — Suspension
- A suspended tenant's staff see a clear banner. Customers cannot start new sessions. Sessions already open can still be billed and closed so no money is stranded.

### Tech_8.6.2 — Data export
- A full export (CSV and JSON in a zip) built by a job and delivered through a signed link.

### Tech_8.6.3 — Deletion
- A request starts a grace period. Financial records are retained for the legally required period. Everything else is removed afterwards. Backups follow Neon's retention.
