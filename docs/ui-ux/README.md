# Kaleva — UI and UX

This folder holds every UI and UX decision for Kaleva: design principles, the design system, screen layouts, copy and interaction rules. It is information, not a task list. Agents' tasks live in [../progress.md](../progress.md) and point back here by ID.

## ID scheme

Every item has a three-part ID: **`UX_P.T.S`**

| Part | Meaning | Example |
|---|---|---|
| `P` | Phase number | `UX_4.…` belongs to Phase 4 |
| `T` | Topic inside that phase | `UX_4.7.…` is topic 7 of Phase 4 (cart and checkout) |
| `S` | Decision inside that topic | `UX_4.7.2` is item 2 of that topic |

Rules:
- **IDs are stable.** Never renumber or reuse. A replaced item is marked `Superseded by UX_x.y.z`.
- **Topic numbers match the other sets.** `UX_4.7`, `Tech_4.7`, `HLD_4.7` and `PRD_4.7` describe the same topic. The topic map is in [../tech-approach/README.md](../tech-approach/README.md). A set with nothing to say about a topic skips that number.
- **Status words:** `[Decided]` agreed with the product owner. `[Proposed]` a recommendation awaiting confirmation. `[Future scope]` designed, do not build yet. `[Open]` needs a decision.
- Terms such as outlet, handle, session and ticket are defined in [../glossary.md](../glossary.md). Use the **user-facing words** in anything a person reads (see `UX_0.1.4`).

Related: [../tech-approach/README.md](../tech-approach/README.md) · [../hld/README.md](../hld/README.md) · [../prd.md](../prd.md) · [../onboarding-ux.md](../onboarding-ux.md)

## Files

| Phase | File |
|---|---|
| 0 Foundation (brand, design system) | [phase-0-foundation.md](./phase-0-foundation.md) |
| 1 Identity, tenancy and access | [phase-1-identity-tenancy-access.md](./phase-1-identity-tenancy-access.md) |
| 2 Restaurant setup and onboarding | [phase-2-setup-onboarding.md](./phase-2-setup-onboarding.md) |
| 3 Menu | [phase-3-menu.md](./phase-3-menu.md) |
| 4 Public site and customer ordering | [phase-4-public-ordering.md](./phase-4-public-ordering.md) |
| 5 Confirmation, kitchen and service | [phase-5-kitchen-service.md](./phase-5-kitchen-service.md) |
| 6 Billing and payments | [phase-6-billing-payments.md](./phase-6-billing-payments.md) |
| 7 Reports and daily operations | [phase-7-reports-operations.md](./phase-7-reports-operations.md) |
| 8 Platform admin and subscriptions | [phase-8-platform-subscriptions.md](./phase-8-platform-subscriptions.md) |
| 9 Back office and expansion | [phase-9-back-office-expansion.md](./phase-9-back-office-expansion.md) |

## Who we design for

| Audience | Device and setting | What they need |
|---|---|---|
| **Diners** | Own phone, one hand, often dim light, patchy signal, in a hurry | Find food, order in a few taps, know what is happening. No sign-up friction. |
| **Kitchen and counter staff** | Wall or counter tablet, wet or busy hands, glancing from two metres | Big, unmistakable tickets. Sound. No hunting through menus. |
| **Waiters** | Phone, standing, moving | Which table needs me now. One-tap actions. |
| **Owners and managers** | Phone for setup, laptop for reports | Setup that feels guided, clear numbers they can trust. |
| **Super Admin** | Laptop | Dense, accurate, safe. |

## Design stance (summary)

These come from the design brief process in the `frontend-design` and `ui-ux-pro-max` skills, applied to Kaleva. Full detail is in `UX_0.1` and `UX_0.6`.

1. **One memorable idea: the ticket slip.** The kitchen "pass" where paper tickets hang is Kaleva's visual motif. Order cards, the customer's "order sent" screen and receipts share one notched-edge ticket shape with a monospace number. Everything around it stays quiet and disciplined.
2. **Two moods, one system.** Staff screens are dense, high-contrast and calm. Customer and public screens are spacious and warm. They share tokens.
3. **Restaurants get their own look inside safe limits.** Public pages use a theme preset and an accent colour from a checked list, so every restaurant looks like itself and stays readable.
4. **Status is never colour alone.** Every state has a word and an icon as well as a colour.
5. **Plain words.** Sentence case, active voice, the same verb for an action everywhere. Errors say what happened and how to fix it.
6. **Accessible by default.** WCAG 2.2 AA, 44 px minimum touch targets (48 px in the kitchen), visible keyboard focus, reduced-motion respected.

## How an agent should use these files

1. Find your task in `progress.md` and read the `UX_` IDs it lists.
2. Use the tokens and components from `UX_0.6` instead of inventing values. No raw hex in components.
3. Use the user-facing words from `UX_0.1.4` in all text.
4. Build mobile first. Check 375 px and 1024 px layouts, light and dark where staff screens support it.
5. Every screen needs loading, empty, error and success states (`UX_0.6.8`).
6. If something is not decided here, do not guess. Add a question to `braindump.md`.

## Skills used to prepare these decisions
`ui-ux-pro-max` (design-system search: a restaurant palette and font pairing were evaluated, one pairing is kept as a restaurant theme preset), `frontend-design` (brief-first design process, anti-default checks), `design-system` (three-layer tokens), `ui-styling` (shadcn/ui and Tailwind patterns), `react-best-practices` (performance rules in the tech set).
