# UX — Phase 2: Restaurant setup and onboarding

IDs: `UX_2.T.S`. Related: `PRD_2.*`, `HLD_2.*`, `Tech_2.*`. Index: [README.md](./README.md). Flow detail: [../onboarding-ux.md](../onboarding-ux.md).

**What this phase delivers:** the guided onboarding experience, the settings screens, the page-address and public-page editor, tables and QR screens, and the setup checklist.
**Depends on:** Phase 1 shell and Phase 0 design system.

---

## UX_2.1 — Onboarding wizard

### UX_2.1.1 — Structure [Decided]
- A stepper: left side on desktop, a compact progress bar on phones. Each step shows a tick when done and can be reopened. A line such as "About 6 minutes left" updates as steps complete.
- One decision per screen on phones. Large, tappable answer cards for questions with a few options (for example "One outlet", "2 to 5", "6 or more").
- A "Skip for now" link on every optional step. Required-for-go-live steps say why they are needed.
- A "Need help?" link on every step.
- Progress saves automatically. Returning later resumes at the same step with a short "Welcome back" line.

### UX_2.1.2 — Question screens [Decided]
Each question has a heading in plain words, one line of "why we ask", and pre-selected most-likely answers. Examples:
| Screen | Heading | Why we ask |
|---|---|---|
| Outlets | How many outlets do you run? | This sets up your dashboard the right way. You can add more later. |
| Kitchen | How is food prepared? | If you have one kitchen, we will keep things simple. If you have several counters, orders go to the right one. |
| Tables | How many tables do you have? | We will create them and your QR codes now. |
| Team | Who will use Kaleva? | We will suggest the right access levels. |
| Tax | Are you registered for GST? | We will set up taxes on your bills. |

### UX_2.1.3 — Live previews [Proposed]
Beside the menu builder and the page-address step, a `PhoneFrame` shows what customers will see, updating as the owner types. Under tables, a QR preview card shows the table name.

### UX_2.1.4 — Guided test order [Decided]
The last step lets the owner "play both sides": a QR on screen to scan with their phone, a split view that shows the order arriving on the dashboard, then the confirm tap and the ticket reaching the kitchen view. A short celebration states how long setup took. Test orders are labelled "Test" everywhere.

## UX_2.2 — Settings screens

### UX_2.2.1 — Layout [Decided]
Settings is a page with sections in a left list (desktop) or stacked cards (phone): Restaurant, Outlets, Ordering, Billing and tax, Public page, Team. Each section has a clear Save button and unsaved-change warning.

### UX_2.2.2 — Ordering section [Decided]
- A switch: **"Staff confirm orders before they go to the kitchen"**, on by default. Helper text: "When this is on, new customer orders wait for your team to confirm them. When off, orders go straight to the kitchen."
- When an Admin turns it off while orders are waiting, a dialog says: "3 orders are still waiting for confirmation. They will stay waiting until your team handles them. New orders will go straight to the kitchen." Buttons: "Turn off" and "Cancel".
- A field for how many minutes before a waiting order alerts the manager, shown only when the switch is on.
- Only Admins see these controls as editable. Others see them read-only with "Only Admins can change this."

### UX_2.2.3 — Billing and tax section [Decided]
- A two-choice control: "Menu prices include tax" or "Menu prices exclude tax (tax is added at billing)". Default is exclude.
- A live example under it: "A Rs 100 item will show as Rs 100 and tax is added at billing" versus "...as Rs 100 including tax."
- When changing it, a warning: "Your menu prices will not change. The same prices will be read as {including tax or excluding tax}. This affects new orders only."

### UX_2.2.4 — Hours editor [Decided]
Rows per weekday with open and close times, an "Add another time" link for split shifts, "Copy to all days", and support for closing after midnight shown as "closes 1:00 am next day".

## UX_2.3 — Page address and public page editor

### UX_2.3.1 — Page address picker [Decided]
- Label "Your page address". Shows `kaleva.example/` as a fixed prefix and the input after it. The domain shown is the real domain once chosen.
- While typing it checks availability after a short pause and shows "Available", "Taken. Try {suggestion}" or "Not allowed. Use letters, numbers and dashes."
- Uppercase is accepted and shown in lowercase with a note: "Addresses are not case sensitive."
- Changing it later shows: "Your old address will keep working and send people to the new one."

### UX_2.3.2 — Public page editor [Proposed]
Two columns on desktop, tabs on phone: **Edit** and **Preview** (a `PhoneFrame`). Fields: page on or off, tagline, about, cuisine tags, logo, cover image, theme preset (four visual cards), accent colour (eight swatches), contact details to show, social links. Featured dishes are chosen here (see `UX_3.7`).

### UX_2.3.3 — Image helpers [Decided]
Logo and cover uploaders show the ideal size, crop to the right shape, show a progress bar and an "Image too large" message with the limit.

## UX_2.4 — Tables and QR codes

### UX_2.4.1 — Tables screen [Decided]
Tables grouped by area as cards or a compact grid. A "Add tables" dialog with two modes: "Add one" and "Add many" (for example "Tables 1 to 20"). Each table shows label, seats, status and a QR button.

### UX_2.4.2 — QR actions [Decided]
Per table: Download, Print, Replace code. A top-level "Print all QR codes" opens an A4 print layout with several `QrCard` per page showing the table name large and "Scan to order" under the code.
"Replace code" explains: "The old QR code will stop working for new scans. People already ordering are not affected."

### UX_2.4.3 — Disabled tables [Decided]
A disabled table is greyed with the label "Not taking orders".

## UX_2.5 — Kitchen counters

### UX_2.5.1 — Screen [Decided]
Shown only when the owner said the outlet has several counters. A simple list with a name and an optional short code. The default counter is marked and cannot be deleted. Menu items choose a counter in the menu builder.

## UX_2.6 — Taxes

### UX_2.6.1 — Screen [Proposed]
A short list of tax rates (name, percentage, applies from). A "GSTIN" field with inline format checking ("GSTIN should be 15 characters"). A service charge row with an on and off switch, percentage and a "taxable" checkbox. All amounts display with `MoneyText`.

## UX_2.7 — Setup checklist

### UX_2.7.1 — Component [Decided]
`SetupChecklist` on the dashboard until everything is done. Shows "Setup 5 of 8", each item with a status and a button that opens the exact screen. Required items for going live are marked.

### UX_2.7.2 — Go-live moment [Decided]
When the last required item is complete, the checklist is replaced by a "You are ready to take orders" card with the page address and a "Copy link" button.
