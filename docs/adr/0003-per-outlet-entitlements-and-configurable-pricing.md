# ADR 0003: Pricing is per outlet, access is computed from dates, and every number is edited by a Super Admin

Date: 2026-11-01 · Status: accepted by the owner (direction), implementation on `dev` · Refs: `PRD_8.2`, `PRD_8.3`, `Tech_8.2.1`, braindump A150 to A160

## Context

Kaleva moved from three tiered plans with limits on staff, orders and outlets to one rule: **restaurants are not penalised for growing**. One core subscription per outlet, optional paid add-ons per outlet, a free trial, a short payment window instead of an instant shutdown, and a Super Admin who can change every price and rule without a deploy. The old design charged per restaurant, capped staff and orders, hardcoded the plan list in code, let a prepaid restaurant never expire, and only stopped new tables.

## Options

| Option | Good | Bad |
|---|---|---|
| Keep one subscription per restaurant and add outlet and add-on counts to it | Small change | A single status cannot say that one outlet paid and another did not. Add-ons with their own dates do not fit. |
| A stored status per outlet, moved by a daily job | Simple to read | The cron schedules are off (A95), so a stored status goes stale and would let an unpaid outlet work, or stop a paid one. |
| **Dates per outlet and product, state computed on every request** | Always right, with no job. Per-outlet and per-add-on by construction. The payment window is just a number of hours after an end time. | Every gate does a few small reads. Reports that want a status need the summary row. |

## Decision

1. **`branch_entitlements`** holds one row per outlet and product with `trial_ends_at` and `paid_through`. `resolveAccess` turns those and the `grace_hours` setting into trial, active, grace or expired at the moment of the request. Add-ons need the core product to be trial or active, never grace.
2. **One gate on the server.** New orders and sessions call `assertPosAllowed`; add-ons call `requireEntitlement`. Restricted mode refuses new orders but never strands an open table, never hides history, exports or billing, and never deletes anything.
3. **The catalogue is data.** The `plans` table became the product catalogue (`kind`, `sellable`, `sort_order`), `plan_prices` is a price per product per number of days, and trial length, trial add-ons, the payment window, reminder days and the final warning live in `platform_settings`. Migration 0028 only seeds starting values. Promo codes are a table a Super Admin manages. Every change needs a written reason and is audited. The runtime role can read all of it and write none of it.
4. **Money moves only on a verified webhook.** A payment stores the price it was quoted at and is applied exactly once, under a row lock, guarded by `applied_at`, and only if the amount matches. The provider sits behind an interface. The generic provider completes payments only in the sandbox. A Super Admin can record an offline payment through the same path.
5. **The one-row `subscriptions` summary stays**, rewritten whenever entitlements change and by the daily sweep. It feeds Super Admin lists only. Access never reads it.
6. **Guest data is gated in the services** by permission (history, spend, feedback, marketing, export), consent is per channel and kept as history, and exports and profile views are audited.
7. **Shared devices use PINs**: a signed cookie tied to the device session names the staff member who has taken over.

## Consequences

- Staff, order, outlet, table, QR and menu limits are gone. `max_*` and `features` on `plans` are legacy columns, dropped later in a reviewed migration. `usage_records` stays as statistics.
- Kaleva is not GST-registered, so prices carry no GST and invoices show no tax (A161). A registration later needs a rate and a reviewed invoice layout (H.6).
- A price change applies to payments started after it. A started payment keeps its quote. An AutoPay mandate keeps the cap it was approved at, so a large price rise needs the owner to approve AutoPay again.
- Reminders and AutoPay collections need `/api/jobs/daily` to be called (A95). Gating does not.
- Which payment provider supports one-time UPI and UPI AutoPay is still open (Q8). Until one is connected, online checkout is sandbox only and offline payments are recorded by a Super Admin.
- A module that has not been paid for is not there: the menu, the permission screens and the pages leave out Stock and Purchases without Inventory and Guests without CRM, and the services refuse too (A162).
- CRM is a product row that cannot be bought. Marketing audiences and the marketing columns of an export need it, so nothing promotional can be sent until it launches. Messaging credits are not built.
- Legal review is still needed for consent wording, privacy notices, retention and the restricted-mode export rules.

## Rollback

Everything added is additive. Migration 0028 keeps the old plan columns and tables, retires the three tiers instead of deleting them, and repoints the summary row. To go back, restore the previous release: the old code reads the old columns, which are untouched. `branch_entitlements` and the payment tables can stay unused.
