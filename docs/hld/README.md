# Kaleva — High-Level Design (HLD)

This folder records the design-level decisions behind Kaleva: how the system is shaped, what it does and why. It holds decisions that have already been taken, plus clearly marked proposals that still need confirmation. It is information, not a task list. Agents' tasks live in [../progress.md](../progress.md) and point back here by ID.

## ID scheme

Every item has a three-part ID: **`HLD_P.T.S`**

| Part | Meaning | Example |
|---|---|---|
| `P` | Phase number | `HLD_4.…` belongs to Phase 4 |
| `T` | Topic inside that phase | `HLD_4.6.…` is topic 6 of Phase 4 (table sessions) |
| `S` | Decision inside that topic | `HLD_4.6.1` is decision 1 of that topic |

Rules:
- **IDs are stable.** Never renumber or reuse. A replaced decision is marked `Superseded by HLD_x.y.z` and stays in place.
- **Topic numbers match the other sets.** `HLD_4.6`, `Tech_4.6` and `UX_4.6` describe the same topic. The topic map is in [../tech-approach/README.md](../tech-approach/README.md).
- **Status words:** `[Decided]` was agreed with the product owner. `[Proposed]` is a recommendation awaiting confirmation. `[Future scope]` is designed but must not be built yet. `[Open]` means a decision is still needed.
- Each decision states the choice and, where useful, the reason.

Related sets: [../tech-approach/README.md](../tech-approach/README.md) (`Tech_`), [../ui-ux/README.md](../ui-ux/README.md) (`UX_`), [../prd.md](../prd.md).

## Files

| Phase | File |
|---|---|
| 0 Foundation | [phase-0-foundation.md](./phase-0-foundation.md) |
| 1 Identity, tenancy and access | [phase-1-identity-tenancy-access.md](./phase-1-identity-tenancy-access.md) |
| 2 Restaurant setup and onboarding | [phase-2-setup-onboarding.md](./phase-2-setup-onboarding.md) |
| 3 Menu | [phase-3-menu.md](./phase-3-menu.md) |
| 4 Public site and customer ordering | [phase-4-public-ordering.md](./phase-4-public-ordering.md) |
| 5 Confirmation, kitchen and service | [phase-5-kitchen-service.md](./phase-5-kitchen-service.md) |
| 6 Billing and payments | [phase-6-billing-payments.md](./phase-6-billing-payments.md) |
| 7 Reports and daily operations | [phase-7-reports-operations.md](./phase-7-reports-operations.md) |
| 8 Platform admin and subscriptions | [phase-8-platform-subscriptions.md](./phase-8-platform-subscriptions.md) |
| 9 Back office and expansion | [phase-9-back-office-expansion.md](./phase-9-back-office-expansion.md) |

## The system on one page

```
        Customers (phone browser)                    Restaurant staff (browser)
   landing /  restaurant page /{handle}              sign in -> /app (permission-based screens)
   table QR -> /t/{token} -> order                   Super Admin -> /platform
                 |                                              |
                 +----------------- Next.js app ----------------+
                          (modular monolith, one deployment)
        modules: identity, tenancy, access, onboarding, menu, tables, public,
                 customers, ordering, kitchen, realtime, billing, reporting,
                 platform, subscriptions, inventory, crm
                 |                  |                  |
            PostgreSQL (Neon)    Ably (signals)     Inngest (jobs)
            source of truth      refetch hints      retries, timers
```

Key shapes that every decision builds on:
1. One organisation owns many outlets (branches). A single-outlet restaurant sees no branch layer. [Decided]
2. Access is Super Admin, restaurant Admin and Staff holding a permission set. [Decided]
3. Customers browse freely, then scan a table QR to order. The first order opens a shared table session that closes when the bill is paid or staff close it. [Decided]
4. The database is the source of truth. Realtime messages are only hints to refetch. [Decided]
5. Two Git branches: `dev` and `main`. [Decided]
