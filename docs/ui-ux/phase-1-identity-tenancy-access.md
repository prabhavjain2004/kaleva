# UX — Phase 1: Identity, tenancy and access

IDs: `UX_1.T.S`. Related: `PRD_1.*`, `HLD_1.*`, `Tech_1.*`. Index: [README.md](./README.md).

**What this phase delivers:** sign-in, the staff application shell and navigation, access-level (permission set) screens, staff invitations and the Super Admin sign-in.
**Depends on:** Phase 0 design system.

---

## UX_1.1 — Staff authentication screens

### UX_1.1.1 — Layout [Decided]
- Single centred column on a plain background, max width 400 px. Logo on top, one heading, the form, one secondary link.
- Pages: Sign in, Create account, Check your email, Forgot password, Reset password, Choose a restaurant (when the person belongs to several).
- Every field has a visible label above it. No placeholder-only labels.

### UX_1.1.2 — Behaviour [Decided]
- Email field uses `type="email"` and `autocomplete="email"`. Password field has a show and hide toggle and `autocomplete="current-password"` or `new-password`.
- Errors appear next to the field. A wrong email or password gives one message that does not say which was wrong.
- The primary button names the action: "Sign in", "Create account", "Send reset link", "Set new password".
- After sign-up the screen says "Check your email" with the address, a "Resend email" button that is disabled for 30 seconds, and a "Use a different email" link.

### UX_1.1.3 — Copy [Decided]
| Moment | Text |
|---|---|
| Sign-in heading | Sign in to Kaleva |
| Wrong credentials | The email or password is not right. Try again or reset your password. |
| Rate limited | Too many attempts. Try again in a few minutes. |
| Verify screen | We sent a link to {email}. Open it to finish creating your account. |
| Reset sent | If that email has an account, a reset link is on its way. |

## UX_1.2 — Application shell and navigation

### UX_1.2.1 — Shell [Decided]
- Desktop and tablet: a left sidebar with the navigation, the restaurant name (and outlet switcher in multi-outlet mode) at the top, the person's menu at the bottom.
- Phone: a top bar plus a bottom navigation with at most five items and a "More" item for the rest.
- The sidebar groups items by purpose: Today (orders, kitchen, tables), Menu, Money (billing, reports), Setup, Team.

### UX_1.2.2 — Navigation follows permissions [Decided]
Items appear only when the person holds a permission that makes them useful. Nobody sees a menu item that would only show "you cannot do this". The first screen after sign-in comes from `homeRouteFor` (a kitchen person lands on the station queue, a cashier on billing).

### UX_1.2.3 — Outlet switcher [Decided]
Shown only in multi-outlet mode. A dropdown with search when there are more than eight outlets. The current outlet is always visible. Switching keeps the person on the same screen type.

## UX_1.3 — "You cannot do that" states

### UX_1.3.1 — Pattern [Decided]
When someone reaches a screen or action without permission, show a short message saying what they cannot do and who can change it: "You do not have access to Refunds. Ask an Admin to update your access level." Never a blank page or a raw error code.

## UX_1.4 — Access levels (permission sets)

Words shown to people: **Access level** for a permission set, **Team member** for staff.

### UX_1.4.1 — List screen [Decided]
A table of access levels: name, short description, how many people use it, last changed. A "New access level" button and a "Start from a template" option. Templates are Branch Manager, Cashier, Waiter, Kitchen / Station, Inventory Manager.

### UX_1.4.2 — Editor [Decided]
```
+--------------------------------------------------------------+
| Cashier                                         [Save changes]|
| Handles bills and payments at the counter.                    |
|--------------------------------------------------------------|
| Billing                          View [x]   Manage [x]        |
|   Record payments                         [x]                 |
| Orders                           View [x]   Manage [ ]        |
| Sensitive actions   (grant carefully)                         |
|   Give discounts up to  [ 10 ] %          [x]                 |
|   Issue refunds                           [ ]                 |
|--------------------------------------------------------------|
| Preview: what this person can do                              |
|  - See orders and bills                                       |
|  - Record cash and manual payments                            |
|  - Give discounts up to 10%                                   |
|  - Cannot issue refunds or void items                         |
+--------------------------------------------------------------+
```
- Permissions are grouped by area. View and manage appear as a pair, and turning on manage turns on view.
- Sensitive permissions sit in their own group with a plain warning line.
- A live "what this person can do" summary in plain sentences updates as boxes change.
- The `PermissionMatrix` component builds this screen.

### UX_1.4.3 — Guardrail messages [Decided]
| Situation | Text |
|---|---|
| Deleting a set in use | 4 people use this access level. Move them to another level first. |
| Removing the last Admin | A restaurant needs at least one Admin. Make someone else an Admin first. |
| Editing your own access | You cannot change your own access. Ask another Admin. |

## UX_1.5 — Team and invitations

### UX_1.5.1 — Team list [Decided]
Name, email, access level, outlets, status (Active, Invited, Deactivated). Row actions: Change access, Deactivate. A single "Invite team member" button.

### UX_1.5.2 — Invite dialog [Decided]
Fields in order: Email, Access level, Outlets (all or choose), Kitchen counters (shown only when the chosen level has ticket permissions). The button says "Send invitation". The success notice says "Invitation sent to {email}. It expires in 3 days."

### UX_1.5.3 — Accepting an invitation [Decided]
A page showing the restaurant name, who invited them and what access they will get in plain words. Existing accounts sign in. New people set a name and password.

## UX_1.6 — Super Admin sign-in

### UX_1.6.1 — Visual difference [Proposed]
The platform console has its own sign-in at `/platform/login`, a different accent colour (Turmeric on dark) and a visible "Platform" label, so nobody mistakes it for a restaurant sign-in. It asks for a one-time code from an authenticator app after the password. It is not linked from the public site.

### UX_1.6.2 — Support access prompt [Proposed]
Before opening a restaurant's data, a dialog requires a written reason and shows the time limit: "Access ends in 60 minutes. This is recorded and the owner is told."

## UX_1.7 — Audit views

### UX_1.7.1 — Pattern [Proposed]
A filterable list: when, who, what, which item, reason. Rows expand to show old and new values with personal data masked. Filters: person, action type, date range.
