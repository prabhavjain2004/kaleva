# HLD — Phase 8: Platform admin and subscriptions

**What this phase decides:** the platform console, plans and entitlements, subscription billing, online payments and the tenant lifecycle. **Depends on:** Phases 1 and 6. Requirements: `PRD_8.*` in [../prd.md](../prd.md).

IDs: `HLD_8.T.S`. Related: `Tech_8.*`, `UX_8.*`. Index: [README.md](./README.md).

---

## HLD_8.1 — Platform console

### HLD_8.1.1 — Separate control plane [Decided]
NexGen FC manages tenants, plans, flags and health from a console that is separate from restaurant screens and follows the audited-access rules in `HLD_1.6`.

### HLD_8.1.2 — Feature flags [Decided]
Features such as customer phone verification roll out by flag, per organisation where useful.

---

## HLD_8.2 — Plans and entitlements

### HLD_8.2.1 — Configurable plans [Decided]
Plans, prices, trials and limits are data. Nothing about pricing is hardcoded.

### HLD_8.2.2 — Server-side enforcement [Decided]
Limits and features are enforced in services. A hidden button is not enforcement.

### HLD_8.2.3 — Subscription states [Decided]
Trial, active, past due, grace, suspended, cancelled and expired.

---

## HLD_8.3 — Subscription billing

### HLD_8.3.1 — Verified and repeat-safe [Decided]
Payment provider messages are verified and processed once, however many times they arrive.

### HLD_8.3.2 — Reminders and retries [Decided]
Failed payments trigger defined reminders and retries before any restriction.

### HLD_8.3.3 — Provider [Open]
Razorpay is the candidate, to be confirmed against its recurring-payment features.

---

## HLD_8.4 — Online customer payments

### HLD_8.4.1 — Provider-agnostic [Decided]
Online payments use the same bill and payment logic as manual ones.

### HLD_8.4.2 — Whose gateway [Open]
Whether each restaurant brings its own gateway account or Kaleva collects for them is undecided. It changes onboarding, reconciliation and compliance.

---

## HLD_8.5 — Usage

### HLD_8.5.1 — Limits never strand money [Decided]
Soft limits warn, hard limits block new things, and live orders and payments are never cut off halfway.

---

## HLD_8.6 — Tenant lifecycle

### HLD_8.6.1 — Nothing silently deleted [Decided]
Expiry or suspension never deletes data. Restrictions are defined so active orders and financial records stay consistent.

### HLD_8.6.2 — Suspended restaurants [Proposed]
Staff see a clear banner. New customer sessions are blocked. Sessions already open can still be billed and closed.

### HLD_8.6.3 — Export and deletion [Open]
Owners can export their data. Deletion has a grace period, and financial records are kept for the legally required time. Exact retention periods need a decision.
