# HLD — Phase 1: Identity, tenancy and access

**What this phase decides:** identity realms, the tenant model, isolation, the permission-set access model, staff lifecycle and Super Admin access. **Depends on:** Phase 0. Requirements: `PRD_1.*` in [../prd.md](../prd.md).

IDs: `HLD_1.T.S`. Related: `Tech_1.*`, `UX_1.*`. Index: [README.md](./README.md).

---

## HLD_1.1 — Identity realms

### HLD_1.1.1 — Three realms [Decided]
Staff, Super Admin and customer participants are separate identity realms with separate sign-in, sessions and cookies. Nothing from one realm is accepted by another.

### HLD_1.1.2 — Staff sign-in [Decided]
Staff sign in from the public landing page with email and password. Email is verified before use.

### HLD_1.1.3 — Customers
Customers have no staff account. See `HLD_4.5`.

---

## HLD_1.2 — Tenancy model

### HLD_1.2.1 — Hierarchy [Decided]
Platform → organisation (a restaurant business) → branches (outlets). Organisations own their users' access, settings and data. Branches own tables, sessions, orders and operational settings.

### HLD_1.2.2 — Memberships [Decided]
A person can belong to several organisations, with separate access in each. The active organisation is chosen explicitly and rechecked on every request.

### HLD_1.2.3 — Single and multi outlet [Decided]
Every organisation has at least one branch in the data. For a single-outlet restaurant the interface hides the branch layer. Adding an outlet later reveals it with no data change.

---

## HLD_1.3 — Tenant isolation

### HLD_1.3.1 — Two layers [Decided]
Isolation is enforced twice: in the application's scoped data layer, and by row-level security in the database. A bug in one layer does not expose data because the other still blocks it.

### HLD_1.3.2 — Context from identity only [Decided]
Tenant context comes from the authenticated identity and membership. It never comes from a value sent by the browser.

### HLD_1.3.3 — Negative tests are mandatory [Decided]
Every endpoint is covered by tests that try to cross tenant boundaries and must fail. A new endpoint without such a test cannot be merged.

### HLD_1.3.4 — Public paths [Proposed]
Public pages and customer ordering read only through narrow, explicit read functions that return published data and nothing else.

---

## HLD_1.4 — Access model

### HLD_1.4.1 — Roles [Decided]
- **Super Admin** (NexGen FC): the only platform role.
- **Admin:** all permissions inside an organisation. Several Admins are allowed, one is flagged Owner.
- **Staff:** holds one permission set per assignment.
- **Customer:** public, not a restaurant user.

### HLD_1.4.2 — Permission sets [Decided]
The permission catalog is fixed in code. Restaurants build named sets from it, with a description, and give them to staff. They cannot invent new permissions.

### HLD_1.4.3 — Assignments [Decided]
An assignment links a user, a permission set, a branch scope and an optional station scope. The same person can hold different sets at different branches.

### HLD_1.4.4 — Admin-only actions [Decided]
Managing permission sets, subscription and billing settings, the order-confirmation and tax settings, and deleting the organisation cannot be placed in a permission set.

### HLD_1.4.5 — Sensitive permissions [Decided]
Refunds, voids, comps, discounts, closing and transferring sessions, and viewing full phone numbers are separate permissions so Admins grant them deliberately.

### HLD_1.4.6 — Starter templates [Decided]
New restaurants receive templates (Branch Manager, Cashier, Waiter, Kitchen / Station, Inventory Manager) copied into their own sets. They are not live links.

### HLD_1.4.7 — Guardrails [Decided]
No self-escalation. The last Admin cannot be removed. A set in use cannot be deleted. Permission changes apply at once.

---

## HLD_1.5 — Staff lifecycle

### HLD_1.5.1 — Invitations [Decided]
Single use, expiring, and carrying the permission set and scope the invited person will get.

### HLD_1.5.2 — Deactivation [Decided]
Deactivated staff lose access on their next request.

---

## HLD_1.6 — Platform administration

### HLD_1.6.1 — Super Admin only [Decided]
There is no separate Support role. Super Admin sign-in is separate and protected by two-factor authentication.

### HLD_1.6.2 — Audited access to tenant data [Decided]
Viewing a restaurant's private data requires a written reason, is time-limited and read-only, and is recorded. The restaurant's Owner is informed.

---

## HLD_1.7 — Audit

### HLD_1.7.1 — Principles [Decided]
Sensitive actions write an append-only audit record in the same transaction as the action. Records say who, what, when, old and new values and the reason. Personal data is redacted.

---

## HLD_1.8 — Security baseline

### HLD_1.8.1 — Baseline [Decided]
Rate limits on sign-in and public endpoints, security headers, validated input, no unsafe HTML, and secrets kept out of the repository.
