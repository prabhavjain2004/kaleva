# Kaleva — Onboarding UX

**Companion to:** `PRD_2.1` in [prd.md](./prd.md), `HLD_2.1`, `Tech_2.1` and `UX_2.1`. Tasks: `progress.md` task 2.1.
**Status:** Working design — v1.0

Onboarding is the first product a restaurant owner sees. The goal is a first working test order in minutes, with a setup that already fits their kind of restaurant.

---

## 1. Principles

1. **Ask only what changes the setup.** Every question must switch something on, off or pre-fill. If it does nothing, do not ask it.
2. **Short and skippable.** About 8 questions, answerable in under 3 minutes. Everything except the go-live essentials can be skipped and finished later.
3. **Smart defaults.** Every answer pre-selects the most likely choice. The owner mostly taps "Next".
4. **One thing per screen on mobile.** Many owners will set up from a phone. The whole flow must work well at phone width.
5. **Save as you go.** Each step is saved. Closing the tab and returning resumes exactly where they left off.
6. **Everything is editable later.** Nothing in onboarding is a permanent choice. Say so on screen.
7. **Show, don't tell.** Show a live preview of the customer's phone menu and the QR code as they build.
8. **Plain language.** No jargon such as "tenant", "branch scope" or "modifier group" in the owner's first hour. Use "outlet", "extras" and "kitchen counters".
9. **Finish with a win.** The last step is a guided test order they place from their own phone and see arrive on their dashboard.

---

## 2. Personalisation questions

Each answer is stored on the organisation as its onboarding profile and drives the setup shown below.

| # | Question | Answers | What it changes |
|---|---|---|---|
| 1 | What kind of place is it? | Restaurant, café, bar / pub, quick-service, other | Suggested kitchen counters, and the starting answer to the service question below (quick-service: counter, café: both, others: tables). |
| 2 | How many outlets do you run? | **One outlet**, **2–5 outlets**, **6 or more** | See section 3. The biggest personalisation. |
| 3 | *(No longer asked.)* Is the menu the same at every outlet? | — | Removed: the answer was stored and never read. Every outlet shares the menu, and prices or availability are changed per outlet on the Menu screen (outlet overrides). |
| 4 | How is food prepared? | One kitchen, several counters (kitchen, bar, dosa, tandoor, desserts, coffee) | One kitchen: a single default station and the station screens are hidden. Several: station picker, menu items assigned to stations. |
| 5 | How do you seat guests? | Number of tables, and areas such as indoor, outdoor, rooftop | Bulk-creates tables (for example "Tables 1–20") and areas. Prints the QR sheet. |
| 6 | Who will use Kaleva? | Just me, a small team (2–10), a larger team | Just me: skip staff invites and simplify screens. Team: show the invite step and suggest starter permission sets. |
| 7 | Are you GST registered? | Yes (enter GSTIN), No | Yes: tax setup and invoice fields. No: skip tax setup. Also asks whether menu prices include tax, and whether a service charge applies. |
| 8 | How do you want to build your menu? | Add items myself, import a spreadsheet, start from a template | Opens the matching menu builder. |

Not asked in the first version: marketing source, revenue, current POS, language preferences. They do not change setup yet and can be added later.

---

## 3. Single outlet and multiple outlets

The data model always has an organisation and at least one branch. **Only the interface changes.**

| | One outlet | 2–5 outlets | 6 or more |
|---|---|---|---|
| Wording | "Your restaurant" | "Your outlets" | "Your outlets" |
| Outlet switcher | Hidden | Shown | Shown, with search |
| Branch concept in settings | Hidden. The one branch is created silently. | Visible | Visible |
| Setup of extra outlets | Not shown | After outlet 1 is done, "Add another outlet" offers **copy settings and menu from outlet 1** | Same, plus a spreadsheet import of outlets |
| Menu | One menu | Shared menu with optional per-outlet prices and availability | Same, with a central menu owner |
| Reports | Single view | Per outlet and combined | Per outlet and combined, with filters |

A single-outlet restaurant that later opens a second outlet uses "Add another outlet" in settings. The interface then switches to multi-outlet mode with the switcher, and no data needs to be migrated.

---

## 4. The flow

1. **Create account.** Email and password, then email verification. After verifying, they go straight to step 2.
2. **About your restaurant.** Name, kind of place, number of outlets. (Questions 1–2.) Then the **page address**: the owner picks the handle for `domain/<handle>`, checked live with suggestions (`PRD_2.3.1`, `UX_2.3.1`). It can be changed later.
3. **Outlet details.** City, address, opening hours with "same every day" and "copy to all days" shortcuts. For multiple outlets, outlet 1 first. Others can be added after the first test order.
4. **Kitchen setup.** (Question 4.) Station names pre-filled from the kind of place. Also shows the "Staff confirm orders before they go to the kitchen" switch, on by default, with a one-line explanation of what each position means.
5. **Tables.** (Question 5.) Bulk create, then show the QR sheet.
6. **Taxes.** (Question 7.) Skipped for non-GST restaurants. Includes the choice of whether menu prices include or exclude tax (excluding is pre-selected). Show the live effect on a sample bill.
7. **Menu.** (Question 8.) Shows a live phone preview next to the builder. At least one item is required to go live. After the menu, the owner can pick the famous dishes shown on the public page (`UX_3.7`) and style the page (`UX_2.3.2`).
8. **Team.** (Question 6.) Invite staff and choose a permission set for each. Skipped for "just me".
9. **Test order.** Guided "play both sides": the owner scans their own table QR on a phone, orders, then sees the pending order on the dashboard, confirms it and watches it reach the kitchen screen.
10. **Go live.** A final checklist. There is no payment step until the subscriptions module is built (Phase 5), and activation is added then.

**Required to go live:** restaurant name, at least one outlet, at least one table with a QR code, at least one published menu item, tax decision made, and a completed test order.

---

## 5. Interface details

- **Progress:** a stepper (top on mobile, left side on desktop) with an estimate such as "About 6 minutes left". Completed steps show a tick and can be reopened.
- **Skip:** every optional step has "Skip for now". Skipped steps appear in a **Setup checklist** on the dashboard ("Setup 5 of 8") until done.
- **Defaults and presets:** pre-selected answers, "use suggested", and bulk actions such as "Create tables 1 to 20".
- **Live preview:** the customer phone menu and the QR code update as the owner types.
- **Inline help:** one-line examples under fields, and a short "why we ask" under each question.
- **Validation:** friendly, specific messages (for example "GSTIN should be 15 characters"), shown next to the field and never only as a toast.
- **Empty states:** every empty screen explains what belongs there and has one clear action.
- **Celebration:** a clear moment when the first test order arrives. It shows how long setup took.
- **Accessibility and performance:** keyboard navigable, readable contrast, tap targets of at least 44px, and fast on mid-range Android phones over 4G.
- **Help:** a visible "Need help?" link on every step. Assisted setup by NexGen FC is a later option and uses audited Super Admin access.

---

## 6. Data and measurement

- Store the answers as an `onboarding_profile` on the organisation: kind of place, outlet band, menu sameness, prep style, table count, team size, GST registered and menu start choice.
- Track step events (viewed, completed, skipped, abandoned) and timestamps. They provide the PRD metrics: time from registration to first test order, percentage of owners who finish unassisted, and drop-off per step.
- Proposed targets, measured in production: first test order within 20 minutes for a single-outlet restaurant, and at least 70% finishing without help.

---

## 7. Decided and open points

**Decided**
- **Customer menu language:** English only at launch.
- **Order confirmation:** a switch in Admin settings, "Staff confirm orders before they go to the kitchen". On by default, so restaurants that do not want the step can turn it off. Shown in the kitchen step of onboarding. Full rules: `PRD_2.2.1`.
- **Tax on prices:** an Admin setting, "Menu prices include tax" or "exclude tax". Default is exclude. The owner chooses it in the tax step. Full rules: `PRD_2.2.2`.

**Open**
- **GST handling:** a chartered accountant should confirm the tax defaults and invoice fields before launch.
- **Who may onboard:** the Owner only, or any Admin invited before go-live?
- **Assisted onboarding:** will NexGen FC set restaurants up for them? If yes, define the audited access it needs.
- **Menu help:** is a photo-of-menu import worth building after launch?
