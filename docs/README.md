# Kaleva documentation

Start here. Everything about the product is in this folder.

## What is where

| File or folder | What it holds | ID format |
|---|---|---|
| [prd.md](./prd.md) | Product requirements: what Kaleva must do, in phases | `PRD_P.T.S` |
| [tech-approach/](./tech-approach/README.md) | How it is built: stack, tables, endpoints, jobs | `Tech_P.T.S` |
| [hld/](./hld/README.md) | High-level design decisions and the reasons for them | `HLD_P.T.S` |
| [ui-ux/](./ui-ux/README.md) | Design system, screens, copy and interaction rules | `UX_P.T.S` |
| [glossary.md](./glossary.md) | Shared vocabulary. Read this first. | — |
| [schema.md](./schema.md) | Every database table and column, with a one-line description of each | — |
| [schema-reduction-plan.md](./schema-reduction-plan.md) | Proposal to cut the table count: decisions needed, merges, order of work | — |
| [onboarding-ux.md](./onboarding-ux.md) | Detailed onboarding flow design | — |
| [progress.md](./progress.md) | The work list for agents: phases, tasks, subtasks, linked to the IDs above | task numbers `P.T.S` |
| [braindump.md](./braindump.md) | Ideas, assumptions, open questions and risks | — |
| [counter-service.md](./counter-service.md) | Brief for walk-up (counter) outlets: one QR, small daily tokens, Ready and Collected | — |
| [building-plan.md](./building-plan.md) | The old sprint plan. Superseded. History only. | — |

## The numbering that ties it together

Every item has an ID `P.T.S`: **P**hase, **T**opic, **S**ubitem. `4.6.2` is item 2 of topic 6 of Phase 4.

The same `P.T` is the same topic everywhere. For example, topic `4.6` is table sessions:
- `PRD_4.6` says what must happen.
- `HLD_4.6` says what was decided and why.
- `Tech_4.6` says how to build it.
- `UX_4.6` says how it looks and reads.
- `progress.md` task `4.6` is the work to do.

## The phases

| Phase | Title |
|---|---|
| 0 | Foundation |
| 1 | Identity, tenancy and access |
| 2 | Restaurant setup and onboarding |
| 3 | Menu |
| 4 | Public site and customer ordering |
| 5 | Confirmation, kitchen and service |
| 6 | Billing and payments |
| 7 | Reports and daily operations |
| 8 | Platform admin and subscriptions |
| 9 | Back office and expansion |

The full topic list for every phase is in [tech-approach/README.md](./tech-approach/README.md).

## Reading order for a new agent

1. [glossary.md](./glossary.md)
2. The overview and Phase 0 of [prd.md](./prd.md)
3. [progress.md](./progress.md): the rules for agents, then the task you will do
4. The `PRD_`, `HLD_`, `Tech_` and `UX_` IDs listed on that task
5. If something is not decided, add a question to [braindump.md](./braindump.md) and do not guess

## Branches

Two only: `dev` (development, where all work happens) and `main` (production). See `PRD_0.2`.
