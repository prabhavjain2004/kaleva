# Database schema reference

Every table in the Kaleva database and every column in each table, with a one-line description of what it is for.

- **Database:** PostgreSQL on Neon, schema `kaleva`.
- **Size:** 129 tables, 1367 columns, 244 foreign-key constraints (the `__kaleva_migrations` table is included).
- **Source of truth:** the `schema.ts` files under `src/modules/*` and `src/lib/*`, applied through the migrations in `drizzle/`. This file was last checked against the live database on 2026-11-02, after migration `0029_privacy_pins_notices` (every table, column, type, required flag, primary key and foreign key compared). If a migration changes a table, update the matching section here.

## How to read this

| Term | Meaning |
|---|---|
| **Restaurant** | The business. Stored in `organizations`; most tables carry its ID in `organization_id`. |
| **Outlet** | One physical location of a restaurant. Stored in `branches`; outlet-level tables carry `branch_id`. |
| **Tenant isolation** | A restaurant can only ever see its own rows. This is enforced in the app and again by Postgres row-level security. |
| **Paise** | All money is stored as whole numbers in paise (100 paise = Rs 1). There are no decimals for money. |
| **Basis points (bp, bps)** | Percentages stored as whole numbers: 100 bp = 1%, 500 bp = 5%, 10000 bp = 100%. |
| **IDs** | Row IDs are UUIDs (version 7) created by the app, so they sort roughly by creation time. |
| **Append-only** | Some tables (audit log, history, stock ledger) only ever gain rows. The app role cannot edit or delete them. |
| **Key column** | `PK` is the primary key. `FK → table` points at a row in another table. Some links are deliberately not enforced by the database (for example order lines), so history survives deletes. |
| **Required** | `Yes` means the column can never be empty. `No` means it may be empty (null). |

## Contents

- **Platform plumbing**: [`__kaleva_migrations`](#__kaleva_migrations), [`idempotency_records`](#idempotency_records), [`outbox_events`](#outbox_events), [`audit_logs`](#audit_logs)
- **Staff identity (sign-in)**: [`users`](#users), [`sessions`](#sessions), [`accounts`](#accounts), [`customer_users`](#customer_users), [`customer_sessions`](#customer_sessions), [`customer_accounts`](#customer_accounts), [`customer_verifications`](#customer_verifications), [`verifications`](#verifications)
- **Restaurants, outlets and team**: [`organizations`](#organizations), [`branches`](#branches), [`branch_settings`](#branch_settings), [`branch_hours`](#branch_hours), [`branch_special_hours`](#branch_special_hours), [`organization_memberships`](#organization_memberships), [`session_organizations`](#session_organizations), [`onboarding_progress`](#onboarding_progress), [`onboarding_events`](#onboarding_events)
- **Roles and access**: [`permission_sets`](#permission_sets), [`permission_set_items`](#permission_set_items), [`staff_assignments`](#staff_assignments), [`staff_assignment_branches`](#staff_assignment_branches), [`staff_assignment_stations`](#staff_assignment_stations), [`invitations`](#invitations)
- **Tables, QR codes, kitchen counters and tax setup**: [`areas`](#areas), [`tables`](#tables), [`qr_credentials`](#qr_credentials), [`stations`](#stations), [`tax_rates`](#tax_rates), [`service_charge_settings`](#service_charge_settings), [`handles`](#handles), [`public_page_settings`](#public_page_settings), [`media_assets`](#media_assets), [`private_files`](#private_files)
- **Menu**: [`menu_categories`](#menu_categories), [`menu_items`](#menu_items), [`item_variants`](#item_variants), [`modifier_groups`](#modifier_groups), [`modifiers`](#modifiers), [`item_modifier_groups`](#item_modifier_groups), [`menu_change_log`](#menu_change_log), [`branch_item_overrides`](#branch_item_overrides), [`branch_modifier_overrides`](#branch_modifier_overrides), [`branch_menu_settings`](#branch_menu_settings), [`menu_schedules`](#menu_schedules), [`featured_items`](#featured_items), [`menu_item_translations`](#menu_item_translations), [`menu_category_translations`](#menu_category_translations)
- **Customer ordering and kitchen**: [`table_sessions`](#table_sessions), [`session_participants`](#session_participants), [`branch_counters`](#branch_counters), [`orders`](#orders), [`order_lines`](#order_lines), [`order_status_history`](#order_status_history), [`order_revisions`](#order_revisions), [`preparation_tickets`](#preparation_tickets), [`ticket_items`](#ticket_items), [`ticket_status_history`](#ticket_status_history), [`service_requests`](#service_requests), [`notifications`](#notifications)
- **Billing and payments**: [`bills`](#bills), [`bill_lines`](#bill_lines), [`bill_adjustments`](#bill_adjustments), [`payments`](#payments), [`bill_splits`](#bill_splits), [`refunds`](#refunds), [`invoice_sequences`](#invoice_sequences), [`reconciliation_records`](#reconciliation_records), [`online_payment_attempts`](#online_payment_attempts)
- **Reports and exports**: [`daily_closes`](#daily_closes), [`export_jobs`](#export_jobs)
- **Customers and loyalty**: [`org_customers`](#org_customers), [`customer_consents`](#customer_consents), [`loyalty_ledgers`](#loyalty_ledgers), [`loyalty_rules`](#loyalty_rules), [`coupons`](#coupons), [`coupon_redemptions`](#coupon_redemptions), [`guest_feedback`](#guest_feedback), [`customer_bill_links`](#customer_bill_links)
- **Stock, purchasing and expenses**: [`ingredients`](#ingredients), [`stock_locations`](#stock_locations), [`stock_movements`](#stock_movements), [`recipes`](#recipes), [`back_office_settings`](#back_office_settings), [`suppliers`](#suppliers), [`purchase_order_counters`](#purchase_order_counters), [`purchase_orders`](#purchase_orders), [`purchase_order_lines`](#purchase_order_lines), [`supplier_invoices`](#supplier_invoices), [`expense_categories`](#expense_categories), [`expense_entries`](#expense_entries)
- **Integrations, printing and email**: [`api_keys`](#api_keys), [`webhook_endpoints`](#webhook_endpoints), [`webhook_deliveries`](#webhook_deliveries), [`printers`](#printers), [`print_jobs`](#print_jobs), [`email_jobs`](#email_jobs), [`email_unsubscribes`](#email_unsubscribes)
- **Platform admin and subscriptions**: [`platform_admins`](#platform_admins), [`platform_sessions`](#platform_sessions), [`support_access_grants`](#support_access_grants), [`plans`](#plans), [`plan_prices`](#plan_prices), [`subscriptions`](#subscriptions), [`entitlement_overrides`](#entitlement_overrides), [`feature_flags`](#feature_flags), [`feature_flag_overrides`](#feature_flag_overrides), [`platform_settings`](#platform_settings), [`dashboards`](#dashboards), [`usage_records`](#usage_records), [`subscription_invoices`](#subscription_invoices), [`webhook_events`](#webhook_events), [`tenant_deletions`](#tenant_deletions), [`service_invoice_sequences`](#service_invoice_sequences), [`branch_entitlements`](#branch_entitlements), [`entitlement_events`](#entitlement_events), [`billing_accounts`](#billing_accounts), [`mandates`](#mandates), [`mandate_events`](#mandate_events), [`subscription_payments`](#subscription_payments), [`subscription_payment_lines`](#subscription_payment_lines), [`subscription_refunds`](#subscription_refunds), [`promo_codes`](#promo_codes), [`promo_redemptions`](#promo_redemptions), [`billing_notices`](#billing_notices), [`staff_pins`](#staff_pins)

---

## Platform plumbing

Internal tables the app uses to run safely: migration tracking, retry protection, the event queue and the audit trail.

### __kaleva_migrations

Records which database migrations have already been applied, so each one runs only once.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `tag` | text | Yes | PK | Name of the migration that was applied. |
| `hash` | text | Yes |  | Fingerprint of the migration file, to detect if an applied migration was changed later. |
| `applied_at` | timestamptz | Yes |  | When the migration was applied. |

### idempotency_records

Remembers the answer to a request that carries a retry key, so repeating the same request (for example a double tap on "place order") returns the first answer instead of doing it twice.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `scope` | text | Yes |  | What the key is for, including the tenant, for example `order:<tableId>`. Keeps keys from clashing across restaurants. |
| `key` | text | Yes |  | The retry key sent with the request. |
| `request_hash` | text | Yes |  | Fingerprint of the request body, to detect the same key being reused for a different request. |
| `response_status` | integer | No |  | HTTP status of the stored answer. Empty while the first request is still running. |
| `response` | jsonb | No |  | The stored answer that is replayed on a retry. |
| `expires_at` | timestamptz | Yes |  | When this record may be deleted by the cleanup job. |
| `created_at` | timestamptz | Yes |  | When this row was created. |

### outbox_events

The outbox queue: every important change writes an event here in the same transaction, and a background worker delivers it afterwards (realtime screens, email, jobs).

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes |  | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | No |  | The outlet this row belongs to. |
| `type` | text | Yes |  | Kind of event, for example an order being placed. |
| `aggregate_type` | text | Yes |  | The kind of thing the event is about (order, bill and so on). |
| `aggregate_id` | text | Yes |  | The ID of the thing the event is about. |
| `payload` | jsonb | Yes |  | The event's data as JSON. |
| `dedupe_key` | text | No |  | Key that stops the same event being acted on twice by a consumer such as email. |
| `attempts` | integer | Yes |  | How many times delivery has been tried. |
| `next_attempt_at` | timestamptz | Yes |  | Earliest time the next delivery attempt may run. |
| `dispatched_at` | timestamptz | No |  | When the event was delivered. Empty means still waiting. |
| `last_error` | text | No |  | The most recent delivery error, if any. |
| `created_at` | timestamptz | Yes |  | When this row was created. |

### audit_logs

Append-only history of who did what: sensitive actions by staff, platform admins, customers and the system. Rows can be added and read but never edited or deleted.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `occurred_at` | timestamptz | Yes |  | When the action happened. |
| `organization_id` | uuid | No |  | The restaurant involved. Empty for platform actions that belong to no restaurant. |
| `branch_id` | uuid | No |  | The outlet this row belongs to. |
| `actor_type` | text | Yes |  | Who acted: staff, platform, customer or system. |
| `actor_id` | text | No |  | ID of the person or system that acted. |
| `action` | text | Yes |  | What was done, as a dotted name such as `permission_set.updated`. |
| `entity_type` | text | Yes |  | The kind of record that was changed. |
| `entity_id` | text | No |  | The ID of the record that was changed. |
| `before` | jsonb | No |  | The old values, with personal data removed. |
| `after` | jsonb | No |  | The new values, with personal data removed. |
| `reason` | text | No |  | The reason the person gave, when one was required. |
| `request_id` | text | No |  | ID of the web request, to trace one action across logs. |
| `ip` | text | No |  | IP address the action came from. |
| `user_agent` | text | No |  | Browser or device that made the request. |

---

## Staff identity (sign-in)

Staff accounts and their sign-in sessions, plus the separate sign-in tables for customers who order with Google. These are global: one person can belong to several restaurants.

### users

A staff member's account (one per person, across all restaurants).

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `name` | text | Yes |  | The person's name. |
| `email` | text | Yes |  | Sign-in email address. |
| `email_verified` | boolean | Yes |  | Whether the person has confirmed this email address. |
| `image` | text | No |  | Profile picture link, if any. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### sessions

A signed-in staff session (one per browser or device).

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `user_id` | uuid | Yes | FK → `users` | The person who is signed in. |
| `token` | text | Yes |  | Secret value that identifies the session cookie. |
| `expires_at` | timestamptz | Yes |  | When the session stops being valid. |
| `ip_address` | text | No |  | IP address the session started from. |
| `user_agent` | text | No |  | Browser or device of the session. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### accounts

How a user signs in: a password or an external login provider.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `user_id` | uuid | Yes | FK → `users` | The person this sign-in method belongs to. |
| `account_id` | text | Yes |  | The person's ID at the provider (or their own ID for password sign-in). |
| `provider_id` | text | Yes |  | Which sign-in method this is, for example the password provider. |
| `access_token` | text | No |  | Provider access token, if an external login is used. |
| `refresh_token` | text | No |  | Provider refresh token, if an external login is used. |
| `id_token` | text | No |  | Provider identity token, if an external login is used. |
| `access_token_expires_at` | timestamptz | No |  | When the access token expires. |
| `refresh_token_expires_at` | timestamptz | No |  | When the refresh token expires. |
| `scope` | text | No |  | Permissions the provider granted. |
| `password` | text | No |  | The person's password, stored as a hash (never plain text). |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### customer_users

A customer who signed in with Google to order at a table. A separate realm from `users`: a customer is never a staff member and the two never share a cookie or a session.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `name` | text | Yes |  | The name on the Google account. |
| `email` | text | Yes |  | The Google email address (unique). |
| `email_verified` | boolean | Yes |  | Whether Google confirmed the address. |
| `image` | text | No |  | Profile picture link, if any. |
| `phone_encrypted` | text | No |  | The mobile number the customer gave last time, encrypted and unverified, so the next visit does not ask again. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### customer_sessions

Customer sign-in sessions, in their own cookie (`kaleva_customer`).

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `user_id` | uuid | Yes | FK → `customer_users` | The customer. |
| `token` | text | Yes |  | Session token (unique). |
| `expires_at` | timestamptz | Yes |  | When the session stops working. |
| `ip_address` | text | No |  | Address it was created from. |
| `user_agent` | text | No |  | Browser it was created from. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### customer_accounts

The Google link of a customer. There is no password.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `user_id` | uuid | Yes | FK → `customer_users` | The customer. |
| `provider_id` | text | Yes |  | Always `google`. |
| `account_id` | text | Yes |  | The person's Google ID. Unique with the provider. |
| `access_token`, `refresh_token`, `id_token` | text | No |  | Google tokens, encrypted. |
| `access_token_expires_at`, `refresh_token_expires_at` | timestamptz | No |  | When those tokens stop working. |
| `scope` | text | No |  | What Google allowed. |
| `password` | text | No |  | Not used. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### customer_verifications

Short-lived records that tie the return from Google to the sign-in that started it.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `identifier` | text | Yes |  | Hashed identifier of the sign-in. |
| `value` | text | Yes |  | The value to be matched. |
| `expires_at` | timestamptz | Yes |  | When it stops working. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### verifications

Single-use tokens for email verification and password reset.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `identifier` | text | Yes |  | Hashed identifier the token was issued for (for example an email). |
| `value` | text | Yes |  | The token value to be matched. |
| `expires_at` | timestamptz | Yes |  | When the token stops working. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

---

## Restaurants, outlets and team

The restaurant business (organisation), its outlets (branches), opening hours, settings and its members.

### organizations

A restaurant business. It owns its outlets, team, menu and everything below.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `name` | text | Yes |  | The restaurant's name. |
| `outlet_mode` | text | Yes |  | `single` hides the outlet layer in the interface; `multi` shows it. The data always has at least one outlet. |
| `status` | text | Yes |  | Account state: active, suspended, pending_deletion or deleted. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |
| `venue_type` | text | No |  | Onboarding answer: what kind of venue it is. |
| `outlet_band` | text | No |  | Onboarding answer: roughly how many outlets it has. |
| `menu_sameness` | text | No |  | Onboarding answer: whether all outlets share the same menu. |
| `prep_style` | text | No |  | Onboarding answer: how food is prepared (for example one kitchen or several counters). |
| `service_style` | text | No |  | Onboarding answer: how guests get their order: table, counter or both. Empty means table. |
| `team_size` | text | No |  | Onboarding answer: roughly how big the team is. |
| `gst_registered` | boolean | No |  | Whether the business is registered for GST. Empty until the owner decides. |
| `menu_start` | text | No |  | Onboarding answer: how the owner wants to start building the menu. |
| `legal_name` | text | No |  | Registered business name printed on receipts. |
| `gstin` | text | No |  | GST registration number printed on receipts. |
| `tax_decision_at` | timestamptz | No |  | When the owner made the tax decision, used by the go-live checklist. |

### branches

An outlet (one physical location) of a restaurant.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `name` | text | Yes |  | The outlet's name. |
| `timezone` | text | Yes |  | The outlet's time zone, used for business days and menu schedules. |
| `business_day_cutoff` | text | Yes |  | Time (HH:MM) at which one business day ends and the next begins. |
| `invoice_code` | text | Yes |  | The outlet's part of every invoice number it issues: B1, B2 and so on. Set once when the outlet is created and never reassigned, even if the outlet is archived. Unique within the restaurant. |
| `address_line1` | text | No |  | First line of the outlet address. |
| `address_line2` | text | No |  | Second line of the outlet address. |
| `city` | text | No |  | City of the outlet. |
| `state` | text | No |  | State of the outlet. |
| `postal_code` | text | No |  | Postal (PIN) code of the outlet. |
| `status` | text | Yes |  | active or archived. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### branch_settings

Per-outlet switches. One row per outlet, created together with it.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `branch_id` | uuid | Yes | PK, FK → `branches` | The outlet these settings belong to. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `order_confirmation_required` | boolean | Yes |  | Whether staff must confirm an order before it goes to the kitchen. |
| `confirmation_timeout_minutes` | integer | Yes |  | How many minutes staff have to confirm before the order is auto-handled. |
| `prices_include_tax` | boolean | Yes |  | Whether menu prices already include tax (true) or tax is added at billing (false). |
| `stale_session_alert_hours` | integer | Yes |  | After how many hours an open table session triggers a "still open" alert. |
| `ordering_enabled` | boolean | Yes |  | Whether customers can place orders at this outlet right now. |
| `open_override` | boolean | Yes |  | The "Open now" switch. While on, the outlet counts as open whatever its hours say. Not copied to a new outlet. |
| `open_override_since` | timestamptz | No |  | When the "Open now" switch was last turned on. Empty while it is off. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### branch_hours

Opening hours of an outlet, as one or more intervals per weekday.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet. |
| `weekday` | integer | Yes |  | Day of the week, 1 = Monday to 7 = Sunday. |
| `opens_at` | text | Yes |  | Opening time (HH:MM). |
| `closes_at` | text | Yes |  | Closing time (HH:MM). If not after the opening time, it means the next day. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### branch_special_hours

Hours for one date, such as a festive night or a holiday. On that date they replace the weekly hours in `branch_hours`. One row per outlet and date.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches`, unique with `date` | The outlet. |
| `date` | text | Yes |  | The local date at the outlet (YYYY-MM-DD). |
| `closed` | boolean | Yes |  | Shut all day. When true, the two times are empty. |
| `opens_at` | text | No |  | Opening time (HH:MM). Required unless closed. |
| `closes_at` | text | No |  | Closing time (HH:MM). If not after the opening time, it means the next morning. |
| `note` | text | No |  | A short note for the team, such as "Diwali night". |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### organization_memberships

Links a person to a restaurant and says what kind of member they are.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `user_id` | uuid | Yes | FK → `users` | The person. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `kind` | text | Yes |  | `admin` (holds every permission) or `staff` (permissions come from assigned permission sets). |
| `is_owner` | boolean | Yes |  | Whether this is the single Owner of the restaurant (an Admin who also controls subscription and deletion). |
| `status` | text | Yes |  | active or inactive. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### session_organizations

Remembers which restaurant a signed-in session is currently working in. Checked against an active membership on every request.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `session_id` | uuid | Yes | PK, FK → `sessions` | The sign-in session. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant the session is currently using. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### onboarding_progress

Saves where an owner is in the setup wizard, so closing the tab and coming back resumes at the same step.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `organization_id` | uuid | Yes | PK, FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `steps` | jsonb | Yes |  | Status of each setup step, `done` or `skipped` (absent means not reached yet). |
| `current_step` | text | Yes |  | The step the person is on now. |
| `started_at` | timestamptz | Yes |  | When onboarding started. |
| `completed_at` | timestamptz | No |  | When onboarding finished. Empty while still in progress. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### onboarding_events

Funnel events from onboarding (viewed, completed, skipped, abandoned), used to measure how setup is going without a third-party analytics tool.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `step` | text | Yes |  | The setup step the event is about. |
| `event` | text | Yes |  | What happened: viewed, completed, skipped or abandoned. |
| `created_at` | timestamptz | Yes |  | When this row was created. |

---

## Roles and access

Permission sets, who is assigned what, and invitations for new team members.

### permission_sets

A named bundle of permissions (a role) that can be given to staff.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `name` | text | Yes |  | Name of the role. |
| `description` | text | Yes |  | Short explanation of what the role is for. |
| `limits` | jsonb | Yes |  | Limits as JSON, such as a maximum discount percentage. |
| `template_key` | text | No |  | The built-in template this role was copied from. For display only. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### permission_set_items

The individual permissions that belong to a permission set.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `permission_set_id` | uuid | Yes | PK, FK → `permission_sets` | The permission set. |
| `permission` | text | Yes | PK | The permission key that is granted. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |

### staff_assignments

Gives a staff member a permission set.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `user_id` | uuid | Yes | FK → `users` | The staff member. |
| `permission_set_id` | uuid | Yes | FK → `permission_sets` | The role they hold. |
| `all_branches` | boolean | Yes |  | Whether the role applies at every outlet (true) or only at the outlets listed in staff_assignment_branches. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### staff_assignment_branches

The outlets a staff assignment is limited to.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `assignment_id` | uuid | Yes | PK, FK → `staff_assignments` | The staff assignment. |
| `branch_id` | uuid | Yes | PK, FK → `branches` | An outlet the person may work at. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |

### staff_assignment_stations

The kitchen counters a staff assignment is limited to, so a cook sees only their own tickets.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `assignment_id` | uuid | Yes | PK, FK → `staff_assignments` | The staff assignment. |
| `station_id` | uuid | Yes | PK, FK → `stations` | A kitchen counter the person may see and update. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |

### invitations

An invitation emailed to a new team member.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `email` | text | Yes |  | Address the invitation was sent to. |
| `kind` | text | Yes |  | `admin` or `staff`. Admin invitations carry no permission set. |
| `permission_set_id` | uuid | No | FK → `permission_sets` | Role the person gets when they accept (staff only). |
| `all_branches` | boolean | Yes |  | Whether the invitation covers every outlet. |
| `branch_ids` | _uuid[] | Yes |  | The outlets the invitation covers when not all. |
| `station_ids` | _uuid[] | Yes |  | The kitchen counters the invitation covers. |
| `token_hash` | text | Yes |  | SHA-256 of the emailed token. The token itself is never stored. |
| `expires_at` | timestamptz | Yes |  | When the invitation stops working. |
| `used_at` | timestamptz | No |  | When it was accepted. |
| `revoked_at` | timestamptz | No |  | When it was cancelled by an Admin. |
| `invited_by` | uuid | No | FK → `users` | The person who sent the invitation. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

---

## Tables, QR codes, kitchen counters and tax setup

The physical layout of an outlet and the basic tax and service-charge setup.

### areas

A group of tables inside an outlet, such as indoor, rooftop or garden.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet. |
| `name` | text | Yes |  | Name of the area. |
| `sort_order` | integer | Yes |  | Position in lists (smaller comes first). |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### tables

A table (or seat group) in an outlet, with its own QR code. It also holds the two built-in service points an outlet can have for guests without a table: walk-up and takeaway.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet. |
| `area_id` | uuid | No | FK → `areas` | The area it sits in, if any. |
| `label` | text | Yes |  | Name or number shown for the table, for example "T4". |
| `seats` | integer | Yes |  | Number of seats. |
| `kind` | text | Yes |  | `table` for a normal table, `walk_up` or `takeaway` for a service point. An outlet has at most one walk-up and one takeaway row. Defaults to `table`. |
| `status` | text | Yes |  | enabled or disabled. A disabled table accepts no new sessions or orders. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### qr_credentials

The QR code secret of a table. A QR identifies a place, not a person.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet. |
| `table_id` | uuid | Yes | FK → `tables` | The table this QR belongs to. |
| `token_hash` | text | Yes |  | SHA-256 of the QR token, used to look it up on scan. |
| `token_encrypted` | text | Yes |  | Encrypted copy of the token, so an Admin can download the same QR again. |
| `revoked_at` | timestamptz | No |  | When this QR was replaced or switched off. Empty means it is live. |
| `replaced_by` | uuid | No |  | The newer credential that replaced this one. |
| `created_at` | timestamptz | Yes |  | When this row was created. |

### stations

A kitchen counter (preparation station) of an outlet, such as kitchen, bar or dosa.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet. |
| `key` | text | Yes |  | Short lowercase code that menu items point to, for example `kitchen`, `bar`. |
| `name` | text | Yes |  | Name shown to staff. |
| `sort_order` | integer | Yes |  | Position in lists. |
| `is_default` | boolean | Yes |  | Whether this is the outlet's default counter. Every outlet has exactly one. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### tax_rates

A tax rate with an effective date. A rate change is a new row with a later start date, so past bills never change.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `name` | text | Yes |  | Name of the rate, for example "GST 5%". |
| `rate_bp` | integer | Yes |  | Rate in basis points (500 = 5%). |
| `valid_from` | date | Yes |  | First date this rate applies. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### service_charge_settings

Service charge configuration for an outlet. Off by default.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `branch_id` | uuid | Yes | PK, FK → `branches` | The outlet. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `enabled` | boolean | Yes |  | Whether a service charge is added to bills. |
| `rate_bp` | integer | Yes |  | Charge rate in basis points (1000 = 10%). |
| `taxable` | boolean | Yes |  | Whether tax is also charged on the service charge. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### handles

Public web addresses: `domain/<handle>` for a restaurant and `domain/<handle>/<outlet>` for an outlet.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `handle` | text | Yes |  | The lowercase address text. |
| `kind` | text | Yes |  | `organization` for a restaurant address, `outlet` for an outlet's address. |
| `branch_id` | uuid | No | FK → `branches` | The outlet, for outlet addresses. |
| `is_current` | boolean | Yes |  | False for an old address that is kept so it still redirects. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### public_page_settings

How a restaurant's public page looks and what it shows.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `organization_id` | uuid | Yes | PK, FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `published` | boolean | Yes |  | Whether the public page is live. New restaurants start live (defaults to true). |
| `tagline` | text | Yes |  | One-line tagline shown under the name. |
| `about` | text | Yes |  | Longer "about us" text. |
| `cuisine` | _text[] | Yes |  | List of cuisine tags. |
| `logo_media_id` | uuid | No | FK → `media_assets` | The logo picture (a media asset). |
| `cover_media_id` | uuid | No | FK → `media_assets` | The cover picture (a media asset). |
| `theme_preset` | text | Yes |  | Look of the page: classic, modern, street or minimal. |
| `accent` | text | Yes |  | The accent colour id, or `custom`. |
| `accent_custom` | text | No |  | Custom accent colour as a hex code, when accent is `custom`. |
| `social_links` | jsonb | Yes |  | Social media links as JSON. |
| `show_contact` | boolean | Yes |  | Whether contact details are shown on the page. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### media_assets

An uploaded picture. The same bytes uploaded twice give the same row.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `key` | text | Yes |  | Storage path of the file. |
| `url` | text | Yes |  | Public link to the file. |
| `content_type` | text | Yes |  | File type, for example image/webp. |
| `width` | integer | Yes |  | Width in pixels. |
| `height` | integer | Yes |  | Height in pixels. |
| `bytes` | integer | Yes |  | File size in bytes. |
| `content_hash` | text | Yes |  | SHA-256 of the stored file, used to spot duplicates. |
| `purpose` | text | Yes |  | What it is used for: menu or brand. |
| `created_by` | uuid | No |  | The person who uploaded it. |
| `created_at` | timestamptz | Yes |  | When this row was created. |

### private_files

A picture that must stay private, such as the photo of a receipt on an expense. It has no public link: the app reads it back only after a permission check. Nothing points at a row with a foreign key (an expense keeps its own copy of the ID), so the cleanup job finds unused files by asking the owning tables.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `key` | text | Yes |  | Storage path of the file in the private store (unique), `org/<restaurant>/receipts/<id>.webp`. |
| `content_type` | text | Yes |  | File type, for example image/webp. |
| `bytes` | integer | Yes |  | File size in bytes (1 byte to 5 MB). |
| `purpose` | text | Yes |  | What it is used for. Only `receipt` today. |
| `created_by` | uuid | No |  | The person who uploaded it. |
| `created_at` | timestamptz | Yes |  | When this row was created. |

---

## Menu

The menu catalogue, outlet-level differences, schedules, featured dishes and translations.

### menu_categories

A menu category such as Starters, with one level of subcategories.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `parent_id` | uuid | No | FK → `menu_categories` | The parent category, for a subcategory. |
| `name` | text | Yes |  | Category name. |
| `sort_order` | integer | Yes |  | Position in lists. |
| `status` | text | Yes |  | draft or published. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### menu_items

A dish on the menu. Price lives on its variants.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `category_id` | uuid | Yes | FK → `menu_categories` | The category it sits in. |
| `name` | text | Yes |  | Dish name. |
| `description` | text | No |  | Short description shown to guests. |
| `dietary_mark` | text | Yes |  | veg, non_veg or egg. |
| `spice_level` | smallint | No |  | 0 (not spicy) to 3 (very spicy). Empty means not stated. |
| `allergens` | text | No |  | Allergen information as text. |
| `prep_minutes` | integer | No |  | Typical preparation time in minutes. |
| `tax_rate_name` | text | Yes |  | Name of the tax rate that applies (matches tax_rates.name). |
| `station_key` | text | Yes |  | Kitchen counter that prepares it (matches stations.key). |
| `image_asset_id` | uuid | No | FK → `media_assets` | Photo of the dish (a media asset). |
| `sort_order` | integer | Yes |  | Position in lists. |
| `status` | text | Yes |  | draft or published. |
| `available` | boolean | Yes |  | Restaurant-wide availability. False means sold out. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |
| `sold_out_at` | timestamptz | No |  | When it was marked sold out, for the optional daily reset. |

### item_variants

A size or version of a dish. The price lives here. A dish with no real choice has one default variant.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `item_id` | uuid | Yes | FK → `menu_items` | The dish. |
| `name` | text | Yes |  | Variant name, for example "Half" or "Full". |
| `price_paise` | bigint (paise) | Yes |  | Price in paise. |
| `is_default` | boolean | Yes |  | Whether this is the default variant. Exactly one per dish. |
| `available` | boolean | Yes |  | Whether this variant can be ordered. |
| `sort_order` | integer | Yes |  | Position in lists. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |
| `sold_out_at` | timestamptz | No |  | When it was marked sold out. |

### modifier_groups

A reusable group of extras, for example "Choose a sauce". Several dishes can share one group.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `name` | text | Yes |  | Group name. |
| `min_select` | integer | Yes |  | Least number of choices a guest must make (1 or more means required). |
| `max_select` | integer | No |  | Most choices allowed. Empty means no limit. |
| `sort_order` | integer | Yes |  | Position in lists. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### modifiers

One choice inside a group of extras, for example "Extra cheese".

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `group_id` | uuid | Yes | FK → `modifier_groups` | The group it belongs to. |
| `name` | text | Yes |  | Choice name. |
| `price_delta_paise` | bigint (paise) | Yes |  | Extra price in paise (never negative). |
| `available` | boolean | Yes |  | Whether it can be chosen. |
| `sort_order` | integer | Yes |  | Position in lists. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |
| `sold_out_at` | timestamptz | No |  | When it was marked sold out. |

### item_modifier_groups

Connects dishes to the groups of extras they offer.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `item_id` | uuid | Yes | FK → `menu_items` | The dish. |
| `group_id` | uuid | Yes | FK → `modifier_groups` | The group of extras offered with it. |
| `sort_order` | integer | Yes |  | Order in which the groups are shown on the dish. |

### menu_change_log

Readable history of menu changes: who changed what and when. Append-only.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `entity_type` | text | Yes |  | What was changed: category, item, group or import. |
| `entity_id` | uuid | No |  | ID of the changed thing. |
| `entity_name` | text | Yes |  | Short readable name of the thing, so history still makes sense after a delete. |
| `action` | text | Yes |  | What was done (created, updated, deleted and so on). |
| `before` | jsonb | No |  | Only the fields that changed, old values. |
| `after` | jsonb | No |  | Only the fields that changed, new values. |
| `actor_id` | uuid | No |  | The person who made the change. |
| `branch_id` | uuid | No |  | Set when the change applies to one outlet only. |
| `occurred_at` | timestamptz | Yes |  | When the change happened. |

### branch_item_overrides

Outlet-specific differences for a dish or one of its sizes. A value set here wins for that outlet; empty means the restaurant-wide value applies.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet. |
| `item_id` | uuid | Yes | FK → `menu_items` | The dish. |
| `variant_id` | uuid | No | FK → `item_variants` | The size being overridden. Empty means the override is on the dish itself. |
| `price_paise` | bigint (paise) | No |  | Outlet price for this size. Empty means use the restaurant price. |
| `available` | boolean | No |  | Outlet availability. Empty means use the restaurant value. |
| `hidden` | boolean | No |  | Dish rows only. True hides the dish at this outlet. |
| `sold_out_at` | timestamptz | No |  | When it was marked sold out at this outlet. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### branch_modifier_overrides

Sold-out switch for one extra at one outlet.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | PK, FK → `branches` | The outlet. |
| `modifier_id` | uuid | Yes | PK, FK → `modifiers` | The extra. |
| `available` | boolean | Yes |  | Whether it can be chosen at this outlet. |
| `sold_out_at` | timestamptz | No |  | When it was marked sold out here. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### branch_menu_settings

Menu settings for one outlet.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `branch_id` | uuid | Yes | PK, FK → `branches` | The outlet. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `reset_sold_out_daily` | boolean | Yes |  | Whether sold-out switches reset at the start of the next business day. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### menu_schedules

A time window when a category or dish is available (for example breakfast hours). No rows means always available.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `category_id` | uuid | No | FK → `menu_categories` | The category the window applies to (or empty if it is for a dish). |
| `item_id` | uuid | No | FK → `menu_items` | The dish the window applies to (or empty if it is for a category). |
| `days` | _int2[] | Yes |  | Days of the week it applies to, 1 = Monday to 7 = Sunday. |
| `start_minute` | integer | Yes |  | Start of the window, in minutes after midnight. |
| `end_minute` | integer | Yes |  | End of the window, in minutes after midnight. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### featured_items

Dishes the owner features on the public page.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `item_id` | uuid | Yes | FK → `menu_items` | The featured dish. |
| `branch_id` | uuid | No | FK → `branches` | The outlet this list belongs to. Empty means the whole restaurant. |
| `sort_order` | integer | Yes |  | Position in the featured list. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### menu_item_translations

A dish's name and description in another language. Guests see the default text when no translation exists.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `item_id` | uuid | Yes | FK → `menu_items` | The dish. |
| `locale` | text | Yes |  | Language code (currently `hi` for Hindi). |
| `name` | text | Yes |  | Translated dish name. |
| `description` | text | No |  | Translated description. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### menu_category_translations

A category's name in another language.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `category_id` | uuid | Yes | FK → `menu_categories` | The category. |
| `locale` | text | Yes |  | Language code (currently `hi` for Hindi). |
| `name` | text | Yes |  | Translated category name. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

---

## Customer ordering and kitchen

Table sessions, who is at the table, orders, kitchen tickets, waiter calls and alerts.

### table_sessions

One occupied table, from the first scan until it is closed. Customers never see the word "session".

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet. |
| `table_id` | uuid | Yes | FK → `tables` | The table. |
| `status` | text | Yes |  | open, bill_requested or closed. |
| `close_reason` | text | No |  | Why it was closed: paid, staff_closed or no_billable_orders. |
| `close_note` | text | No |  | Free-text note when it was closed. |
| `closed_by` | uuid | No |  | The staff member who closed it. |
| `opened_at` | timestamptz | Yes |  | When the session started. |
| `closed_at` | timestamptz | No |  | When the session ended. |
| `stale_alerted_at` | timestamptz | No |  | When the manager was warned that it has been open too long. |
| `is_test` | boolean | Yes |  | True for a test order made during setup. Test rows are left out of reports, billing totals and stock. |
| `solo` | boolean | Yes |  | True for a one-guest session at a walk-up or takeaway point. Many solo sessions can be open on the same point at once; a real table allows only one live session. Defaults to false. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |
| `unpaid_paise` | bigint (paise) | Yes |  | Amount left unpaid, recorded if it was closed manually with money still due. |

### session_participants

A person (phone) taking part in a table session.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes |  | The outlet. |
| `table_session_id` | uuid | Yes | FK → `table_sessions` | The table session they joined. |
| `display_name` | text | Yes |  | Name the guest gave. |
| `phone_encrypted` | text | Yes |  | Phone number, encrypted. |
| `phone_hash` | text | Yes |  | Keyed hash of the phone number, used for matching without storing it in plain text. |
| `customer_user_id` | uuid | No | FK → `customer_users` | The Google account the guest signed in with to order. Empty for orders placed before sign-in existed. |
| `phone_verified` | boolean | Yes |  | Whether the number is verified. Phone verification is not built yet, so this stays false. |
| `verification_method` | text | No |  | How the number was verified, if it was. |
| `device_token_hash` | text | Yes |  | SHA-256 of the token in the guest's cookie that identifies their device. |
| `last_seen_at` | timestamptz | Yes |  | When the guest was last active. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### branch_counters

Keeps the last order number handed out for an outlet on a business day.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | PK, FK → `branches` | The outlet. |
| `business_date` | date | Yes | PK | The business day. |
| `last_number` | integer | Yes |  | The last order number used that day. |
| `last_token` | integer | Yes |  | The last counter token given out that day, 1 to 999, then back to 1. |

### orders

An order placed by a guest, with its totals frozen at the time it was placed.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet. |
| `table_session_id` | uuid | Yes | FK → `table_sessions` | The table session it belongs to. |
| `table_id` | uuid | Yes |  | The table. |
| `participant_id` | uuid | Yes | FK → `session_participants` | The guest who placed it. |
| `order_number` | integer | Yes |  | Short number said out loud, per outlet and business day. |
| `token_number` | integer | No |  | The small number a counter guest is called by, 1 to 999. Only walk-up and takeaway orders have one. It is free again once the order is collected. |
| `business_date` | date | Yes |  | The business day it belongs to. |
| `status` | text | Yes |  | Where the order is: pending_confirmation, confirmed, in_preparation, ready, served, settled, rejected or cancelled. |
| `status_changed_at` | timestamptz | Yes |  | When the status last changed. |
| `rejected_reason` | text | No |  | Why staff rejected it, if they did. |
| `confirmation_required` | boolean | Yes |  | Whether staff confirmation was required when it was placed. |
| `confirmation_timeout_minutes` | integer | Yes |  | The confirmation timeout in force when it was placed. |
| `prices_include_tax` | boolean | Yes |  | Whether prices included tax when it was placed. |
| `service_charge_bps` | integer | Yes |  | Service charge rate in force, in basis points. |
| `service_charge_taxable` | boolean | Yes |  | Whether the service charge was taxable. |
| `subtotal_paise` | bigint (paise) | Yes |  | Sum of the lines before service charge and tax, in paise. |
| `service_charge_paise` | bigint (paise) | Yes |  | Service charge amount in paise. |
| `tax_paise` | bigint (paise) | Yes |  | Tax amount in paise. |
| `round_off_paise` | bigint (paise) | Yes |  | Rounding adjustment in paise. |
| `total_paise` | bigint (paise) | Yes |  | Final total in paise. |
| `idempotency_key` | text | Yes |  | Retry key, so a re-sent submission returns the same order. |
| `is_test` | boolean | Yes |  | True for a test order made during setup. Test rows are left out of reports, billing totals and stock. |
| `placed_at` | timestamptz | Yes |  | When the guest placed it. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### order_lines

What was ordered, saved exactly as it was ordered. No foreign keys to the menu, so deleting a dish later never changes an order.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes |  | The outlet. |
| `order_id` | uuid | Yes | FK → `orders` | The order. |
| `line_no` | integer | Yes |  | Position of the line in the order. |
| `item_id` | uuid | No |  | The dish (kept for reporting only). |
| `item_name` | text | Yes |  | Dish name at the time. |
| `variant_id` | uuid | No |  | The size (kept for reporting only). |
| `variant_name` | text | Yes |  | Size name at the time. |
| `dietary_mark` | text | Yes |  | veg, non_veg or egg. |
| `station_key` | text | Yes |  | Kitchen counter that prepares it. |
| `unit_price_paise` | bigint (paise) | Yes |  | Price of one portion in paise. |
| `modifiers` | jsonb | Yes |  | The chosen extras as JSON. |
| `unit_total_paise` | bigint (paise) | Yes |  | Price of one portion including extras, in paise. |
| `quantity` | integer | Yes |  | How many portions. |
| `note` | text | No |  | Guest's note for the kitchen. |
| `line_amount_paise` | bigint (paise) | Yes |  | Quantity times unit total, in paise. |
| `tax_rate_bps` | integer | Yes |  | Tax rate applied, in basis points. |
| `tax_paise` | bigint (paise) | Yes |  | Tax on this line in paise. |
| `tax_included` | boolean | Yes |  | Whether the price already included tax. |
| `service_charge_share_paise` | bigint (paise) | Yes |  | This line's share of the service charge, in paise. |

### order_status_history

Append-only history of every order status change.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes |  | The outlet. |
| `order_id` | uuid | Yes | FK → `orders` | The order. |
| `from_status` | text | No |  | Status before the change. |
| `to_status` | text | Yes |  | Status after the change. |
| `actor_type` | text | Yes |  | Who changed it: customer, staff or system. |
| `actor_id` | text | No |  | The person, or a system name such as `auto_accept`. |
| `reason` | text | No |  | Reason, when one was given. |
| `occurred_at` | timestamptz | Yes |  | When it changed. |

### order_revisions

A saved copy of an order from before staff edited it (before confirming).

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes |  | The outlet. |
| `order_id` | uuid | Yes | FK → `orders` | The order. |
| `revision_number` | integer | Yes |  | Which edit this is (1, 2, 3...). |
| `previous_lines` | jsonb | Yes |  | The order's lines before the edit, as JSON. |
| `previous_totals` | jsonb | Yes |  | The order's totals before the edit, as JSON. |
| `reason` | text | Yes |  | Why staff edited it. |
| `note_to_customer` | text | No |  | Message shown to the guest about the change. |
| `revised_by` | uuid | No |  | The staff member who edited it. |
| `created_at` | timestamptz | Yes |  | When this row was created. |

### preparation_tickets

A kitchen ticket: one per kitchen counter for an order.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet. |
| `order_id` | uuid | Yes | FK → `orders` | The order. |
| `station_id` | uuid | No | FK → `stations` | The kitchen counter. Empty if the ticket could not be routed. |
| `station_key` | text | Yes |  | Code of the counter. |
| `status` | text | Yes |  | Ticket state: queued, accepted, preparing, ready or cancelled. |
| `order_number` | integer | Yes |  | The order's short number, shown on the screen. |
| `table_id` | uuid | Yes | FK → `tables` | The table to serve. |
| `is_test` | boolean | Yes |  | True for a test order made during setup. Test rows are left out of reports, billing totals and stock. |
| `is_waste` | boolean | Yes |  | Whether the ticket was marked as wasted food. |
| `accepted_at` | timestamptz | No |  | When the kitchen accepted it. |
| `preparing_at` | timestamptz | No |  | When preparation started. |
| `ready_at` | timestamptz | No |  | When the food was ready. |
| `served_at` | timestamptz | No |  | When it was served. |
| `cancelled_at` | timestamptz | No |  | When it was cancelled. |
| `cancelled_reason` | text | No |  | Why it was cancelled. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### ticket_items

The lines on a kitchen ticket.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes |  | The outlet. |
| `ticket_id` | uuid | Yes | FK → `preparation_tickets` | The ticket. |
| `order_line_id` | uuid | Yes | FK → `order_lines` | The order line this comes from. |
| `item_name` | text | Yes |  | Dish name. |
| `variant_name` | text | Yes |  | Size name. |
| `dietary_mark` | text | Yes |  | veg, non_veg or egg. |
| `station_key` | text | Yes |  | Kitchen counter. |
| `quantity` | integer | Yes |  | How many portions. |
| `modifiers` | jsonb | Yes |  | The chosen extras as JSON. |
| `note` | text | No |  | Guest's note for the kitchen. |
| `created_at` | timestamptz | Yes |  | When this row was created. |

### ticket_status_history

Append-only history of every kitchen ticket status change.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes |  | The outlet. |
| `ticket_id` | uuid | Yes | FK → `preparation_tickets` | The ticket. |
| `from_status` | text | No |  | Status before the change. |
| `to_status` | text | Yes |  | Status after the change. |
| `actor_type` | text | Yes |  | Who changed it: customer, staff or system. |
| `actor_id` | text | No |  | The person or system that changed it. |
| `reason` | text | No |  | Reason, when one was given. |
| `occurred_at` | timestamptz | Yes |  | When it changed. |

### service_requests

A guest's request for a waiter or for the bill. Repeated taps are folded into one.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet. |
| `table_session_id` | uuid | Yes | FK → `table_sessions` | The table session. |
| `table_id` | uuid | Yes | FK → `tables` | The table. |
| `type` | text | Yes |  | call_waiter or request_bill. |
| `status` | text | Yes |  | open, acknowledged or done. |
| `acknowledged_by` | uuid | No |  | The staff member who acknowledged it. |
| `acknowledged_at` | timestamptz | No |  | When it was acknowledged. |
| `done_by` | uuid | No |  | The staff member who completed it. |
| `done_at` | timestamptz | No |  | When it was completed. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### notifications

In-app alerts shown on staff floor screens.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet the alert is for. |
| `type` | text | Yes |  | Kind of alert. |
| `title` | text | Yes |  | Headline of the alert. |
| `body` | text | Yes |  | Alert text. |
| `metadata` | jsonb | Yes |  | Extra details as JSON, such as the table or order involved. |
| `read_at` | timestamptz | No |  | When it was read. Empty means unread. |
| `created_at` | timestamptz | Yes |  | When this row was created. |

---

## Billing and payments

Bills, their lines, discounts, payments, splits, refunds, invoice numbers and online payment attempts.

### bills

The bill for a table session. Recalculated from confirmed orders until frozen at the first payment.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet. |
| `table_session_id` | uuid | Yes | FK → `table_sessions` | The table session it belongs to. |
| `bill_number` | integer | Yes |  | Which bill this is within the session (1, 2, ...). |
| `invoice_number` | text | No |  | Official invoice number, issued from a gapless sequence. |
| `invoice_date` | date | No |  | Date printed on the invoice. |
| `status` | text | Yes |  | open, partially_paid, paid or void. |
| `pricing_mode` | text | Yes |  | Whether prices were tax exclusive or tax inclusive. |
| `subtotal_paise` | bigint (paise) | Yes |  | Sum of lines before discount, service charge and tax, in paise. |
| `discount_paise` | bigint (paise) | Yes |  | Total discount in paise. |
| `service_charge_paise` | bigint (paise) | Yes |  | Service charge in paise. |
| `tax_total_paise` | bigint (paise) | Yes |  | Total tax in paise. |
| `round_off_paise` | bigint (paise) | Yes |  | Rounding adjustment in paise. |
| `total_paise` | bigint (paise) | Yes |  | Final amount to pay, in paise. |
| `paid_paise` | bigint (paise) | Yes |  | Amount paid so far, in paise. |
| `refunded_paise` | bigint (paise) | Yes |  | Amount refunded so far, in paise. |
| `due_paise` | bigint (paise) | Yes |  | Amount still to pay, in paise. |
| `tax_breakup` | jsonb | Yes |  | Tax split by rate, as JSON. |
| `frozen_at` | timestamptz | No |  | When the bill stopped recalculating (first payment). |
| `paid_at` | timestamptz | No |  | When it was fully paid. |
| `voided_at` | timestamptz | No |  | When it was voided. |
| `voided_reason` | text | No |  | Why it was voided. |
| `voided_by` | uuid | No |  | The staff member who voided it. |
| `written_off_paise` | bigint (paise) | Yes |  | The unpaid amount given up when staff closed the table with food served and not paid for. Zero for every other bill. `paid_paise` plus this is the bill total. Defaults to 0. |
| `written_off_reason` | text | No |  | The reason given for closing the table, kept with the write-off. |
| `is_test` | boolean | Yes |  | True for a test order made during setup. Test rows are left out of reports, billing totals and stock. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### bill_lines

A snapshot of an ordered line on a bill.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet. |
| `bill_id` | uuid | Yes | FK → `bills` | The bill. |
| `order_id` | uuid | Yes | FK → `orders` | The order the line comes from. |
| `order_line_id` | uuid | Yes |  | The order line it copies. |
| `item_name` | text | Yes |  | Dish name. |
| `variant_name` | text | Yes |  | Size name. |
| `quantity` | integer | Yes |  | How many portions. |
| `unit_price_paise` | bigint (paise) | Yes |  | Price of one portion in paise. |
| `modifiers` | jsonb | Yes |  | The chosen extras as JSON. |
| `gross_paise` | bigint (paise) | Yes |  | Line amount before discount, in paise. |
| `discount_paise` | bigint (paise) | Yes |  | Discount on the line, in paise. |
| `net_paise` | bigint (paise) | Yes |  | Line amount after discount, in paise. |
| `tax_rate_name` | text | Yes |  | Name of the tax rate applied. |
| `tax_rate_bp` | integer | Yes |  | Tax rate applied, in basis points. |
| `tax_paise` | bigint (paise) | Yes |  | Tax on the line, in paise. |
| `status` | text | Yes |  | active, comped (free) or voided. |
| `adjustment_reason` | text | No |  | Why the line was comped or voided. |
| `comped_by` | uuid | No |  | The staff member who comped it. |
| `voided_by` | uuid | No |  | The staff member who voided it. |
| `is_test` | boolean | Yes |  | True for a test order made during setup. Test rows are left out of reports, billing totals and stock. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### bill_adjustments

A discount, comp or void applied to a bill or a line, with the reason and who approved it.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet. |
| `bill_id` | uuid | Yes | FK → `bills` | The bill. |
| `bill_line_id` | uuid | No |  | The line it applies to. Empty means the whole bill. |
| `type` | text | Yes |  | Kind of adjustment: percent_discount, amount_discount, comp, void or coupon. |
| `percent_bp` | integer | No |  | Discount percentage in basis points, for percent discounts. |
| `amount_paise` | bigint (paise) | Yes |  | Discount amount in paise. |
| `reason` | text | Yes |  | Why it was applied. |
| `applied_by_id` | uuid | Yes |  | The staff member who applied it. |
| `approved_by_id` | uuid | No |  | The staff member who approved it, when approval was needed. |
| `is_test` | boolean | Yes |  | True for a test order made during setup. Test rows are left out of reports, billing totals and stock. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### payments

A payment recorded against a bill.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet. |
| `bill_id` | uuid | Yes | FK → `bills` | The bill. |
| `method` | text | Yes |  | How it was paid: cash, upi_manual, card_manual, other or online. |
| `amount_paise` | bigint (paise) | Yes |  | Amount paid, in paise. |
| `tendered_paise` | bigint (paise) | No |  | Cash handed over by the guest, in paise. |
| `change_paise` | bigint (paise) | No |  | Change returned, in paise. |
| `reference` | text | No |  | Reference such as a UPI or card transaction ID. |
| `status` | text | Yes |  | completed or refunded. |
| `idempotency_key` | text | Yes |  | Retry key, so a repeated tap records the payment once. |
| `recorded_by_id` | uuid | No |  | The staff member who recorded it. Empty when the system recorded it (a verified online payment). |
| `business_date` | text | Yes |  | The business day of the payment. |
| `is_test` | boolean | Yes |  | True for a test order made during setup. Test rows are left out of reports, billing totals and stock. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### bill_splits

One share when a bill is divided by amount, by item or by person.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet. |
| `bill_id` | uuid | Yes | FK → `bills` | The bill. |
| `split_type` | text | Yes |  | by_amount, by_item or by_person. |
| `label` | text | Yes |  | Name of the share, for example the person's name. |
| `amount_paise` | bigint (paise) | Yes |  | Amount of the share, in paise. |
| `status` | text | Yes |  | pending or paid. |
| `payment_id` | uuid | No |  | The payment that settled this share. |
| `is_test` | boolean | Yes |  | True for a test order made during setup. Test rows are left out of reports, billing totals and stock. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### refunds

A refund against a closed bill. The original bill is never changed; a refund adds a row here.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet. |
| `bill_id` | uuid | Yes | FK → `bills` | The bill. |
| `payment_id` | uuid | No | FK → `payments` | The payment being refunded. |
| `amount_paise` | bigint (paise) | Yes |  | Amount refunded, in paise. |
| `reason` | text | Yes |  | Why it was refunded. |
| `notes` | text | No |  | Extra notes. |
| `issued_by_id` | uuid | Yes |  | The staff member who issued it. |
| `business_date` | text | Yes |  | The business day of the refund. |
| `is_test` | boolean | Yes |  | True for a test order made during setup. Test rows are left out of reports, billing totals and stock. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### invoice_sequences

Gapless invoice number counter, one per outlet per financial year.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `branch_id` | uuid | Yes | PK, FK → `branches` | The outlet. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `financial_year` | text | Yes | PK | The financial year, for example `2026-27`. |
| `last_sequence` | integer | Yes |  | The last invoice number used. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### reconciliation_records

End-of-day check of expected payments against counted cash for an outlet.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet. |
| `business_date` | text | Yes |  | The business day. |
| `total_bills_count` | integer | Yes |  | Number of bills that day. |
| `total_billed_paise` | bigint (paise) | Yes |  | Total billed, in paise. |
| `total_paid_paise` | bigint (paise) | Yes |  | Total paid, in paise. |
| `total_refunded_paise` | bigint (paise) | Yes |  | Total refunded, in paise. |
| `net_collected_paise` | bigint (paise) | Yes |  | Paid minus refunded, in paise. |
| `by_method` | jsonb | Yes |  | Totals per payment method, as JSON. |
| `counted_cash_paise` | bigint (paise) | No |  | Cash actually counted, in paise. |
| `variance_paise` | bigint (paise) | No |  | Counted cash minus expected cash, in paise. |
| `notes` | text | No |  | Notes about the day. |
| `closed_by_id` | uuid | No |  | The staff member who closed the day. |
| `closed_at` | timestamptz | No |  | When it was closed. |
| `is_test` | boolean | Yes |  | True for a test order made during setup. Test rows are left out of reports, billing totals and stock. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### online_payment_attempts

An online payment started for a bill. It is marked paid only by a verified gateway webhook, never by a redirect.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet. |
| `bill_id` | uuid | Yes | FK → `bills` | The bill. |
| `provider` | text | Yes |  | The payment gateway. |
| `provider_order_id` | text | Yes |  | The gateway's ID for this attempt. |
| `provider_payment_id` | text | No |  | The gateway's ID for the payment, once made. |
| `amount_paise` | bigint (paise) | Yes |  | Amount requested, in paise. |
| `status` | text | Yes |  | created, paid, failed or expired. |
| `payment_id` | uuid | No | FK → `payments` | The payment recorded once it succeeded. |
| `failure_reason` | text | No |  | Why it failed. |
| `expires_at` | timestamptz | Yes |  | When the payment link stops working. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

---

## Reports and exports

Daily closing snapshots and large export files.

### daily_closes

The formal closing of a business day for an outlet, with a snapshot of sales, collections and open items.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet. |
| `business_date` | date | Yes |  | The business day that was closed. |
| `status` | text | Yes |  | closed or reopened. |
| `total_bills_count` | integer | Yes |  | Number of bills that day. |
| `total_billed_paise` | bigint (paise) | Yes |  | Total billed, in paise. |
| `gross_sales_paise` | bigint (paise) | Yes |  | Sales before discounts, in paise. |
| `discounts_paise` | bigint (paise) | Yes |  | Total discounts, in paise. |
| `net_sales_paise` | bigint (paise) | Yes |  | Sales after discounts, in paise. |
| `taxes_paise` | bigint (paise) | Yes |  | Total tax, in paise. |
| `service_charge_paise` | bigint (paise) | Yes |  | Total service charge, in paise. |
| `round_off_paise` | bigint (paise) | Yes |  | Total rounding, in paise. |
| `written_off_paise` | bigint (paise) | Yes |  | Unpaid amounts given up on bills settled on this day by closing a table, in paise. Defaults to 0. |
| `expected_cash_paise` | bigint (paise) | Yes |  | Cash that should be in the drawer, in paise. |
| `counted_cash_paise` | bigint (paise) | Yes |  | Cash actually counted, in paise. |
| `variance_paise` | bigint (paise) | Yes |  | Counted minus expected cash, in paise. |
| `by_method` | jsonb | Yes |  | Totals per payment method, as JSON. |
| `open_sessions_count` | integer | Yes |  | Tables still open at closing. |
| `unsettled_paise` | bigint (paise) | Yes |  | Amount still unpaid at closing, in paise. |
| `notes` | text | No |  | Notes about the day. |
| `closed_by_id` | uuid | Yes |  | The staff member who closed it. |
| `closed_at` | timestamptz | Yes |  | When it was closed. |
| `reopened_by_id` | uuid | No |  | The staff member who reopened it. |
| `reopened_at` | timestamptz | No |  | When it was reopened. |
| `reopen_reason` | text | No |  | Why it was reopened. |
| `is_test` | boolean | Yes |  | True for a test order made during setup. Test rows are left out of reports, billing totals and stock. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### export_jobs

A large export (data download or report CSV) built in the background. The finished file waits here until its link expires.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `requested_by_user_id` | uuid | Yes |  | The person who asked for it. |
| `kind` | text | Yes |  | tenant_data or report_csv. |
| `params` | jsonb | Yes |  | What was asked for (report type, outlet, dates), as JSON. |
| `status` | text | Yes |  | Job state: queued, running, ready, failed or expired. |
| `file_name` | text | No |  | Name of the finished file. |
| `content_type` | text | No |  | File type of the finished file. |
| `size_bytes` | integer | No |  | Size of the finished file. |
| `storage_key` | text | No |  | Where the finished file sits in the private file store, when one is set up. Then `content` stays empty. |
| `content` | bytea | No |  | The file's bytes, only when this deployment has no private file store (size-capped). |
| `error` | text | No |  | Error message if it failed. |
| `expires_at` | timestamptz | No |  | When the download link stops working and the file is removed. |
| `ready_at` | timestamptz | No |  | When the file became ready. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

---

## Customers and loyalty

Guest records, consent, loyalty points, coupons and feedback. Guests are added by hand by staff; nothing is matched by phone until phone verification exists.

### org_customers

A guest record belonging to one restaurant.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `name` | text | No |  | Guest's name. |
| `phone` | text | No |  | Phone number, encrypted. Shown masked unless the person may see full numbers. |
| `phone_hash` | text | Yes |  | Keyed hash of the phone number for lookups. |
| `visit_count` | integer | Yes |  | Number of visits linked to this guest. |
| `total_spend_paise` | bigint (paise) | Yes |  | Total spend across linked visits, in paise. |
| `loyalty_balance` | integer | Yes |  | Current loyalty points. |
| `last_visit_at` | timestamptz | No |  | When the guest last visited. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |
| `phone_last4` | text | No |  | Last four digits of the phone number, so a guest can be recognised without decrypting the number. |
| `phone_verified` | boolean | Yes |  | Whether the number is verified. Stays false until phone verification is built. |
| `notes` | text | No |  | Staff notes about the guest. |

### customer_consents

A guest's consent choices. Each change is a new row; the latest row for a purpose counts.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `customer_id` | uuid | Yes | FK → `org_customers` | The guest. |
| `purpose` | text | Yes |  | What consent is for: marketing_sms, receipt_whatsapp or loyalty. |
| `granted` | boolean | Yes |  | True if consent was given, false if withdrawn. |
| `revoked_at` | timestamptz | No |  | Unused leftover from the first schema. |
| `source` | text | Yes |  | Where the consent came from (default: staff_entry). |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |
| `recorded_by_id` | uuid | No |  | The staff member who recorded it. |

### loyalty_ledgers

Append-only list of loyalty point changes. The guest's balance is kept in step in the same transaction.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `customer_id` | uuid | Yes | FK → `org_customers` | The guest. |
| `points_change` | integer | Yes |  | Points added (positive) or used (negative). |
| `reason` | text | Yes |  | Why the points changed: order_earned, reward_redeemed, manual_adjustment or bonus. |
| `reference_type` | text | No |  | Kind of record that caused the change (for example a bill). |
| `reference_id` | text | No |  | ID of the record that caused the change. |
| `note` | text | No |  | Free-text note. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |
| `created_by_id` | uuid | No |  | The staff member who made the change. |

### loyalty_rules

How points are earned and used. One row per restaurant.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `organization_id` | uuid | Yes | PK, FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `enabled` | boolean | Yes |  | Whether loyalty is turned on. |
| `points_per_block` | integer | Yes |  | Points given for each block of spend. |
| `block_paise` | bigint (paise) | Yes |  | Size of one spend block, in paise (for example 10000 = Rs 100). |
| `point_value_paise` | bigint (paise) | Yes |  | What one point is worth when redeemed, in paise. |
| `min_redeem_points` | integer | Yes |  | Smallest number of points that can be redeemed at once. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### coupons

A code the cashier can apply to a bill. Limits are checked on the server.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `code` | text | Yes |  | The coupon code. |
| `description` | text | No |  | What the coupon is for. |
| `type` | text | Yes |  | percent or amount. |
| `value` | integer | Yes |  | Basis points for percent (1000 = 10%), paise for amount. |
| `min_bill_paise` | bigint (paise) | Yes |  | Smallest bill the coupon works on, in paise. |
| `valid_from` | date | No |  | First date the coupon works. |
| `valid_to` | date | No |  | Last date the coupon works. |
| `max_uses` | integer | No |  | How many times it can be used in total. Empty means unlimited. |
| `used_count` | integer | Yes |  | How many times it has been used. |
| `active` | boolean | Yes |  | Whether the coupon can be used. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### coupon_redemptions

Records which coupon was used on which bill. A bill takes a coupon once.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet this row belongs to. |
| `coupon_id` | uuid | Yes | FK → `coupons` | The coupon. |
| `bill_id` | uuid | Yes | FK → `bills` | The bill. |
| `discount_paise` | bigint (paise) | Yes |  | Discount given, in paise. |
| `redeemed_by_id` | uuid | Yes |  | The staff member who applied it. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### guest_feedback

A guest's rating of a visit, given from the receipt link. One per bill.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet this row belongs to. |
| `bill_id` | uuid | Yes | FK → `bills` | The bill being rated. |
| `rating` | smallint | Yes |  | Rating from 1 to 5. |
| `comment` | text | No |  | Optional comment. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### customer_bill_links

A paid bill that staff attached to a guest. Visits, spend and points follow from this link, once per bill.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet this row belongs to. |
| `customer_id` | uuid | Yes | FK → `org_customers` | The guest. |
| `bill_id` | uuid | Yes | FK → `bills` | The bill. |
| `spend_paise` | bigint (paise) | Yes |  | Amount counted toward the guest's spend, in paise. |
| `points_awarded` | integer | Yes |  | Loyalty points given for this bill. |
| `linked_by_id` | uuid | Yes |  | The staff member who linked it. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

---

## Stock, purchasing and expenses

Ingredients, stock movements, recipes, suppliers, purchase orders and expense tracking.

### ingredients

An ingredient the restaurant keeps in stock.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `name` | text | Yes |  | Ingredient name. |
| `unit` | text | Yes |  | Unit of counting: g, kg, ml, l or pcs. |
| `min_stock_threshold` | numeric(14,3) | Yes |  | Low-stock alert level. |
| `cost_paise_per_unit` | bigint | Yes |  | Average cost of one unit in paise, updated on each receipt. |
| `active` | boolean | Yes |  | Whether the ingredient is in use. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### stock_locations

A place where stock is kept, for example a store room or a bar.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet this row belongs to. |
| `name` | text | Yes |  | Location name. |
| `is_default` | boolean | Yes |  | Whether this is the default location. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### stock_movements

The stock ledger. Rows are never changed or deleted; the balance is the sum of the rows and mistakes are fixed with a new row.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet this row belongs to. |
| `ingredient_id` | uuid | Yes | FK → `ingredients` | The ingredient. |
| `location_id` | uuid | Yes | FK → `stock_locations` | The stock location. |
| `quantity_change` | numeric(14,3) | Yes |  | Amount added (positive) or removed (negative), in the ingredient's unit. |
| `reason` | text | Yes |  | Why stock changed: opening, purchase_receipt, order_consumed, order_restored, waste, adjustment, transfer_in or transfer_out. |
| `reference_type` | text | No |  | Kind of record that caused it (an order, a purchase order, a transfer or a person's entry). |
| `reference_id` | text | No |  | ID of the record that caused it. |
| `note` | text | No |  | Free-text note. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |
| `unit_cost_paise` | bigint (paise) | No |  | Cost of one unit for receipts, in paise. |
| `created_by_id` | uuid | No |  | The person who made the entry. |

### recipes

What one portion of a dish (or an extras choice) uses.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `menu_item_id` | uuid | Yes | FK → `menu_items` | The dish. |
| `variant_id` | uuid | No |  | The size it applies to. Empty means every size. |
| `ingredient_id` | uuid | Yes | FK → `ingredients` | The ingredient used. |
| `quantity_required` | numeric(14,3) | Yes |  | Amount of the ingredient used per portion. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |
| `modifier_id` | uuid | No |  | The extras choice it applies to. Empty means the dish itself. |

### back_office_settings

Settings shared by stock, purchasing and expenses. One row per restaurant.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `organization_id` | uuid | Yes | PK, FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `allow_negative_stock` | boolean | Yes |  | Whether manual write-offs and transfers may take stock below zero. |
| `purchase_approval_above_paise` | bigint (paise) | No |  | A purchase order above this amount needs an Admin to send it. Empty means no limit. |
| `expense_approval_above_paise` | bigint (paise) | No |  | An expense above this amount needs someone else to approve it. Empty means no limit. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### suppliers

A supplier the restaurant buys from.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `name` | text | Yes |  | Supplier name. |
| `contact_name` | text | No |  | Contact person. |
| `phone` | text | No |  | Phone number. |
| `email` | text | No |  | Email address. |
| `gstin` | text | No |  | GST number. |
| `notes` | text | No |  | Free-text notes. |
| `active` | boolean | Yes |  | Whether the supplier is in use. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### purchase_order_counters

Counter that gives readable purchase order numbers (PO-0001) for a restaurant.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `organization_id` | uuid | Yes | PK, FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `last_number` | integer | Yes |  | The last number used. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### purchase_orders

An order placed with a supplier: draft, sent, partially received, received or cancelled.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet this row belongs to. |
| `supplier_id` | uuid | Yes | FK → `suppliers` | The supplier. |
| `po_number` | text | Yes |  | Readable number such as PO-0001. |
| `status` | text | Yes |  | draft, sent, partially_received, received or cancelled. |
| `expected_on` | date | No |  | Date the goods are expected. |
| `notes` | text | No |  | Free-text notes. |
| `total_paise` | bigint (paise) | Yes |  | Total expected cost, in paise. |
| `created_by_id` | uuid | Yes |  | The person who created it. |
| `sent_at` | timestamptz | No |  | When it was sent to the supplier. |
| `received_at` | timestamptz | No |  | When the goods were received. |
| `cancelled_at` | timestamptz | No |  | When it was cancelled. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### purchase_order_lines

One ingredient on a purchase order.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet this row belongs to. |
| `purchase_order_id` | uuid | Yes | FK → `purchase_orders` | The purchase order. |
| `ingredient_id` | uuid | Yes | FK → `ingredients` | The ingredient. |
| `quantity_ordered` | numeric(14,3) | Yes |  | Amount ordered. |
| `unit_cost_paise` | bigint (paise) | Yes |  | Expected cost of one unit, in paise. |
| `quantity_received` | numeric(14,3) | Yes |  | Amount received so far. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### supplier_invoices

A supplier's own invoice, with a due date and whether it has been paid.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet this row belongs to. |
| `purchase_order_id` | uuid | No | FK → `purchase_orders` | The purchase order it relates to, if any. |
| `supplier_id` | uuid | Yes | FK → `suppliers` | The supplier. |
| `invoice_number` | text | Yes |  | The supplier's invoice number. |
| `invoice_date` | date | Yes |  | Date on the invoice. |
| `due_date` | date | No |  | Date payment is due. |
| `amount_paise` | bigint (paise) | Yes |  | Invoice amount, in paise. |
| `status` | text | Yes |  | unpaid or paid. |
| `paid_at` | timestamptz | No |  | When it was paid. |
| `notes` | text | No |  | Free-text notes. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### expense_categories

A category for grouping expenses, for example Rent or Utilities.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `name` | text | Yes |  | Category name. |
| `description` | text | No |  | What the category covers. |
| `active` | boolean | Yes |  | Whether the category is in use. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### expense_entries

A recorded expense. Expenses are never part of sales reports.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet this row belongs to. |
| `category_id` | uuid | Yes | FK → `expense_categories` | The category. |
| `amount_paise` | bigint (paise) | Yes |  | Amount spent, in paise. |
| `expense_date` | date | Yes |  | Date of the expense. |
| `payment_status` | text | Yes |  | paid or pending. |
| `receipt_url` | text | No |  | Unused leftover from the first schema. |
| `note` | text | No |  | Free-text note. |
| `paid_at` | timestamptz | No |  | When it was paid. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |
| `due_date` | date | No |  | Date payment is due, for unpaid expenses. |
| `receipt_asset_id` | uuid | No |  | Picture of the receipt (a media asset). |
| `approval_status` | text | Yes |  | Whether approval is needed and its outcome (not_required, pending, approved or rejected). |
| `created_by_id` | uuid | Yes |  | The person who entered it. |
| `decided_by_id` | uuid | No |  | The person who approved or rejected it. |
| `decided_at` | timestamptz | No |  | When the decision was made. |
| `decision_note` | text | No |  | Note explaining the decision. |

---

## Integrations, printing and email

API keys, outbound webhooks, printers and the email queue.

### api_keys

An API key for outside systems. The key is shown once; only its hash is stored.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `name` | text | Yes |  | Name chosen for the key. |
| `prefix` | text | Yes |  | First characters of the key, so people can tell keys apart. |
| `key_hash` | text | Yes |  | Hash of the full key. |
| `scopes` | _text[] | Yes |  | What the key is allowed to do. |
| `branch_id` | uuid | No |  | The outlet a print-bridge key may read. Empty for restaurant-wide keys. |
| `created_by_id` | uuid | Yes |  | The person who created the key. |
| `last_used_at` | timestamptz | No |  | When the key was last used. |
| `revoked_at` | timestamptz | No |  | When the key was switched off. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### webhook_endpoints

A web address that Kaleva sends event notifications to.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `url` | text | Yes |  | The https address that receives events. |
| `secret_encrypted` | text | Yes |  | Secret used to sign each delivery, stored encrypted. |
| `events` | _text[] | Yes |  | The event types sent to this address. |
| `description` | text | No |  | What the endpoint is for. |
| `active` | boolean | Yes |  | Whether deliveries are being sent. |
| `consecutive_failures` | integer | Yes |  | Failed deliveries in a row. The endpoint is switched off at the limit. |
| `created_by_id` | uuid | Yes |  | The person who created it. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### webhook_deliveries

One event queued for one webhook endpoint, sent by a job with retries.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `endpoint_id` | uuid | Yes |  | The webhook endpoint. |
| `event_type` | text | Yes |  | Kind of event. |
| `event_id` | text | Yes |  | The outbox event ID, so one event is delivered to one endpoint once. |
| `body` | text | Yes |  | The text sent. |
| `status` | text | Yes |  | queued, delivered or failed. |
| `attempts` | integer | Yes |  | How many times sending was tried. |
| `next_attempt_at` | timestamptz | Yes |  | Earliest time of the next attempt. |
| `response_status` | integer | No |  | HTTP status the receiver answered with. |
| `last_error` | text | No |  | The most recent error. |
| `delivered_at` | timestamptz | No |  | When it was delivered. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### printers

A printer set up for an outlet.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet. |
| `name` | text | Yes |  | Printer name. |
| `kind` | text | Yes |  | browser (print from the browser) or bridge (kitchen printer reached through a local bridge). |
| `station_id` | uuid | No |  | The kitchen counter whose tickets it prints. Empty means receipts only. |
| `paper_width_mm` | integer | Yes |  | Paper width, 58 or 80 mm. |
| `auto_print_tickets` | boolean | Yes |  | Whether kitchen tickets print as soon as an order is confirmed. |
| `active` | boolean | Yes |  | Whether the printer is in use. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### print_jobs

A document waiting to be printed. It stays queued until a printer picks it up, so an offline printer never delays an order.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet. |
| `printer_id` | uuid | No | FK → `printers` | The printer it is meant for. |
| `kind` | text | Yes |  | ticket, receipt or test. |
| `subject_id` | text | No |  | What it is about (ticket or bill ID), so the same thing is not queued twice. |
| `status` | text | Yes |  | queued, printed or failed. |
| `document` | jsonb | Yes |  | The lines to print, laid out as text with a few styles, as JSON. |
| `attempts` | integer | Yes |  | How many times printing was tried. |
| `last_error` | text | No |  | The most recent error. |
| `printed_at` | timestamptz | No |  | When it was printed. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### email_jobs

The email queue. A job is created from an outbox event and sent by a background worker.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `template` | text | Yes |  | Which email template to use. |
| `audience` | text | Yes |  | Who receives it: org_admins (the restaurant's Admins) or user (one person). |
| `user_id` | uuid | No |  | The person to mail, when the audience is a single user. |
| `category` | text | Yes |  | critical (no unsubscribe link) or digest (has one). |
| `payload` | jsonb | Yes |  | Template values as JSON. Never holds an email address, token or secret. |
| `dedupe_key` | text | Yes |  | Unique key so one event sends one email even if delivered twice. |
| `status` | text | Yes |  | queued, sending, sent, failed or skipped. |
| `attempts` | integer | Yes |  | How many times sending was tried. |
| `next_attempt_at` | timestamptz | Yes |  | Earliest time of the next attempt. |
| `delivered_to` | jsonb | Yes |  | Hashes of the addresses already mailed, so a retry never mails someone twice. |
| `sent_at` | timestamptz | No |  | When it was sent. |
| `last_error` | text | No |  | The most recent error. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### email_unsubscribes

A person who asked to stop one kind of digest email for one restaurant.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `email_hash` | text | Yes |  | Hash of the person's email address. |
| `category` | text | Yes |  | Which kind of email they stopped (digest). |
| `created_at` | timestamptz | Yes |  | When this row was created. |

---

## Platform admin and subscriptions

Super Admin accounts, support access, plans and pricing, subscriptions, feature flags and deletion requests.

### platform_admins

A Super Admin account for running the platform. Separate from restaurant staff.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `email` | text | Yes |  | Sign-in email address. |
| `name` | text | Yes |  | The person's name. |
| `password_hash` | text | Yes |  | Password, stored as a scrypt hash. |
| `totp_secret_enc` | text | Yes |  | Two-factor secret, stored encrypted. Two-factor is mandatory. |
| `totp_last_step` | integer | Yes |  | Last accepted two-factor time step, so a code cannot be used twice. |
| `status` | text | Yes |  | active or disabled. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### platform_sessions

A signed-in Super Admin session.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `admin_id` | uuid | Yes | FK → `platform_admins` | The Super Admin. |
| `token_hash` | text | Yes |  | SHA-256 of the cookie token. |
| `mfa_verified_at` | timestamptz | No |  | When the second step (one-time code) was passed. Empty means password only. |
| `expires_at` | timestamptz | Yes |  | When the session stops being valid. |
| `ip` | text | No |  | IP address of the session. |
| `user_agent` | text | No |  | Browser or device of the session. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### support_access_grants

A time-limited, read-only permission for a Super Admin to look at one restaurant's private data. The Owner is emailed and every use is audited.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `admin_id` | uuid | Yes | FK → `platform_admins` | The Super Admin who was granted access. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `reason` | text | Yes |  | Written reason for the access (at least 10 characters). |
| `scope` | text | Yes |  | What access is allowed (read only). |
| `expires_at` | timestamptz | Yes |  | When the grant ends. |
| `revoked_at` | timestamptz | No |  | When it was cancelled early. |
| `owner_notified_at` | timestamptz | No |  | When the restaurant's Owner was told. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### plans

The product catalogue: the core subscription and optional add-ons, edited by a Super Admin. The table keeps its old name. The three limit columns and `features` belong to the old tiered plans, are no longer read, and are dropped in a later migration.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `name` | text | Yes |  | Product name shown to owners. |
| `slug` | text | Yes |  | The product key, for example `kaleva-pos` or `inventory`. |
| `description` | text | No |  | What the product offers. |
| `active` | boolean | Yes |  | Whether the product exists for restaurants. |
| `kind` | text | Yes |  | core (every outlet needs it) or addon (optional, needs the core one). |
| `sellable` | boolean | Yes |  | Whether it can be bought. Off keeps CRM out of checkout until it launches. |
| `sort_order` | integer | Yes |  | Order shown. |
| `max_outlets` | integer | Yes |  | Legacy. Not read. |
| `max_staff` | integer | Yes |  | Legacy. Not read. |
| `max_monthly_orders` | integer | Yes |  | Legacy. Not read. |
| `features` | _text[] | Yes |  | Legacy. Not read. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### plan_prices

The price of a product per outlet for a number of days, tax included. Edited by a Super Admin.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `plan_id` | uuid | Yes | FK → `plans` | The product. |
| `billing_cycle` | text | No |  | Legacy (monthly or annual). Not read. |
| `duration_days` | integer | Yes |  | How many days one purchase covers, for example 30, 90, 180 or 360. |
| `price_paise` | bigint (paise) | Yes |  | Price per outlet in paise. |
| `currency` | text | Yes |  | Currency code (default INR). |
| `active` | boolean | Yes |  | Whether this length can be bought. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### subscriptions

A restaurant's subscription and where it is in its life.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `plan_id` | uuid | Yes | FK → `plans` | The plan. |
| `status` | text | Yes |  | Subscription state: trial, active, past_due, grace, suspended, cancelled or expired. |
| `billing_cycle` | text | Yes |  | monthly or annual. |
| `current_period_start` | timestamptz | Yes |  | Start of the current paid period. |
| `current_period_end` | timestamptz | Yes |  | End of the current paid period. |
| `trial_ends_at` | timestamptz | No |  | When the free trial ends. |
| `cancel_at_period_end` | boolean | Yes |  | Whether it will stop at the end of the period. |
| `provider_subscription_id` | text | No |  | The payment provider's ID for this subscription. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |
| `status_changed_at` | timestamptz | Yes |  | When the status last changed, used to measure how long it has been late. |
| `notice_sent_for` | text | No |  | The status the restaurant was last emailed about, so each step is announced once. |
| `suspended_by` | text | No |  | Who suspended it: `billing` (lifts on payment) or `platform` (does not). |

### entitlement_overrides

A per-restaurant exception to its plan's limits or features.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `feature_key` | text | Yes |  | The limit or feature being changed. |
| `limit_value` | integer | No |  | New limit. Empty means no change to the limit. |
| `enabled` | boolean | Yes |  | Whether the feature is on for this restaurant. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### feature_flags

A global on/off switch for a feature.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `key` | text | Yes |  | Name of the flag. |
| `description` | text | No |  | What the flag controls. |
| `default_bool` | boolean | Yes |  | Whether the flag is on by default. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### feature_flag_overrides

A per-restaurant override of a feature flag.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `flag_key` | text | Yes |  | The flag being overridden. |
| `enabled` | boolean | Yes |  | Whether the flag is on for this restaurant. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### platform_settings

A system-wide choice a Super Admin makes on the platform console, such as which AI provider reads menu pictures. Global, not tenant data. The app can read it and never write it. It holds choices, never secrets: API keys stay in the environment.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `key` | text | Yes |  | Name of the setting, for example `ai.provider`. |
| `value` | text | Yes |  | What was chosen, for example `gemini`. |
| `updated_by` | uuid | No | FK → `platform_admins` | The Super Admin who last changed it. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### dashboards

A custom dashboard on the stakeholder overview: a name and an ordered list of widget choices. It stores choices only, never a query. A `shared` dashboard is read by everyone who holds the stakeholder overview and changed by Admins; a `private` one is read and changed by the person who made it, and the database policy repeats that rule.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `name` | text | Yes |  | What the person called it, 1 to 60 characters. |
| `visibility` | text | Yes |  | `shared` (everyone with the overview can open it) or `private` (only its owner). |
| `owner_user_id` | uuid | Yes |  | The person who made it. |
| `widgets` | jsonb | Yes |  | The widgets in order, up to 24. Each is a type from the fixed catalogue with its size and options. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### usage_records

Monthly usage counts per restaurant, used to check plan limits.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `metric` | text | Yes |  | What is counted: outlets, staff or monthly_orders. |
| `period` | text | Yes |  | The period counted, for example a month. |
| `count` | integer | Yes |  | The count for that period. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### subscription_invoices

An invoice Kaleva issues to a restaurant for its subscription fee.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `subscription_id` | uuid | No | FK → `subscriptions` | The subscription. |
| `invoice_number` | text | Yes |  | Invoice number. |
| `amount_paise` | bigint (paise) | Yes |  | Total charged, tax included, in paise. |
| `currency` | text | Yes |  | Currency code (default INR). |
| `status` | text | Yes |  | Invoice state: draft, open, paid, uncollectible or void. |
| `period_start` | timestamptz | Yes |  | Start of the period covered. |
| `period_end` | timestamptz | Yes |  | End of the period covered. |
| `paid_at` | timestamptz | No |  | When it was paid. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |
| `subtotal_paise` | bigint (paise) | Yes |  | Amount before tax, in paise. |
| `tax_paise` | bigint (paise) | Yes |  | Tax, in paise. |
| `tax_rate_bp` | integer | Yes |  | Tax rate, in basis points. |
| `description` | text | Yes |  | What the invoice is for, for example "Growth plan, monthly". |
| `provider_payment_id` | text | No |  | The payment provider's ID for the charge, so a repeated webhook cannot issue a second invoice. |

### webhook_events

A log of events received from payment and billing providers, processed once each.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `provider` | text | Yes |  | The provider that sent it. |
| `event_id` | text | Yes |  | The provider's ID for the event. |
| `event_type` | text | Yes |  | Kind of event. |
| `payload` | text | Yes |  | The raw event body. |
| `status` | text | Yes |  | pending, processed or failed. |
| `processed_at` | timestamptz | No |  | When it was processed. |
| `error` | text | No |  | Error message if it failed. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### tenant_deletions

A restaurant's request to delete its account, with a grace period.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. Keeps each restaurant's data separate. |
| `requested_by_user_id` | uuid | Yes |  | The person who asked. |
| `reason` | text | Yes |  | Why they asked. |
| `scheduled_for` | timestamptz | Yes |  | When the deletion will happen. |
| `status` | text | Yes |  | pending, cancelled or executed. |
| `cancelled_at` | timestamptz | No |  | When the request was cancelled. |
| `executed_at` | timestamptz | No |  | When the deletion ran. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### service_invoice_sequences

Gapless invoice numbering for Kaleva's own subscription invoices, one counter per financial year.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `financial_year` | text | Yes | PK | The financial year, for example `2026-27`. |
| `last_sequence` | integer | Yes |  | The last invoice number used. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### branch_entitlements

What one outlet may use: one row per outlet and product, holding only dates. Whether an outlet is in trial, paid, in its payment window or restricted is worked out from these dates at the moment of each request.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant this row belongs to. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet. |
| `product_id` | uuid | Yes | FK → `plans` | The product (core subscription or add-on). |
| `source` | text | Yes |  | How access was obtained: trial, paid or granted. |
| `trial_ends_at` | timestamptz | No |  | When the free trial ends. |
| `paid_through` | timestamptz | No |  | The exact instant the paid period ends (30 days is 30 times 24 hours). |
| `cancelled_at` | timestamptz | No |  | When the owner switched an add-on off. It runs to its paid-through time and is not renewed. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### entitlement_events

Append-only history of what changed for an outlet: trial started or extended, activated, renewed, granted, switched off or on, refunded.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant. |
| `branch_id` | uuid | No |  | The outlet it was about. |
| `product_slug` | text | Yes |  | The product key. |
| `type` | text | Yes |  | What happened. |
| `detail` | text | No |  | A readable line, for example the new paid-through time. |
| `payment_id` | uuid | No |  | The payment behind it, if any. |
| `actor_type` | text | Yes |  | system, staff or platform. |
| `created_at` | timestamptz | Yes |  | When it happened. |

### billing_accounts

How a restaurant prefers to pay (manual prepaid or UPI AutoPay). One row per restaurant.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant. |
| `payment_preference` | text | Yes |  | prepaid or autopay. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### mandates

A UPI AutoPay mandate. Only the provider's reference is stored. A mandate is pending until the owner approves it and the provider confirms it by webhook. One live mandate per restaurant.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant. |
| `provider` | text | Yes |  | The payment provider. |
| `provider_mandate_id` | text | No |  | The provider's reference. |
| `status` | text | Yes |  | pending, active, paused, cancelled or failed. |
| `max_amount_paise` | bigint (paise) | Yes |  | The most one collection may take, as approved. |
| `authorised_at` | timestamptz | No |  | When the owner approved it. |
| `authorised_by_user_id` | uuid | No |  | Who approved it. |
| `cancelled_at` | timestamptz | No |  | When it was cancelled. |
| `cancel_reason` | text | No |  | Why it was cancelled. |
| `last_failure_at` | timestamptz | No |  | When the last collection failed. |
| `last_failure_reason` | text | No |  | Why it failed. A failed collection is not a cancelled mandate. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### mandate_events

Append-only history of a mandate: requested, authorised, charge failed, cap exceeded, cancelled.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant. |
| `mandate_id` | uuid | Yes | FK → `mandates` | The mandate. |
| `type` | text | Yes |  | What happened. |
| `detail` | text | No |  | A readable line. |
| `created_at` | timestamptz | Yes |  | When it happened. |

### subscription_payments

A payment for subscription time. Created with the price it was quoted at, and turned into paid time only by a verified provider webhook or a Super Admin recording an offline payment. `applied_at` makes sure that happens once.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. Sent to the provider as the reference. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant. |
| `provider` | text | Yes |  | generic, manual, promo (a promo covered it) or a real provider. |
| `provider_order_id` | text | No |  | The provider's order. |
| `provider_payment_id` | text | No |  | The provider's payment. Unique per provider. |
| `method` | text | Yes |  | upi, autopay or manual. |
| `status` | text | Yes |  | created, pending, succeeded, failed, refunded or partially_refunded. |
| `mandate_id` | uuid | No | FK → `mandates` | The mandate an AutoPay collection used. |
| `idempotency_key` | text | Yes |  | Stops the same checkout being created twice. Unique per restaurant. |
| `list_total_paise` | bigint (paise) | Yes |  | The price before any promo code. |
| `discount_paise` | bigint (paise) | Yes |  | What a promo code took off. |
| `total_paise` | bigint (paise) | Yes |  | What the owner pays, tax included. |
| `promo_code_id` | uuid | No | FK → `promo_codes` | The code used. |
| `promo_code` | text | No |  | The code as shown to the owner. |
| `refunded_paise` | bigint (paise) | Yes |  | How much has been handed back. |
| `failure_reason` | text | No |  | Why it failed. |
| `paid_at` | timestamptz | No |  | When it was confirmed. |
| `applied_at` | timestamptz | No |  | When the time was added. Set once. |
| `invoice_id` | uuid | No |  | The invoice issued for it. |
| `created_by_user_id` | uuid | No |  | The owner who started it. |
| `note` | text | No |  | For an offline payment: the reference and reason. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### subscription_payment_lines

What a payment buys: one outlet, one product, a number of days.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant. |
| `payment_id` | uuid | Yes | FK → `subscription_payments` | The payment. |
| `branch_id` | uuid | Yes | FK → `branches` | The outlet. |
| `product_id` | uuid | Yes | FK → `plans` | The product. |
| `product_slug` | text | Yes |  | The product key at the time. |
| `product_name` | text | Yes |  | The product name at the time. |
| `branch_name` | text | Yes |  | The outlet name at the time. |
| `days` | integer | Yes |  | Days of access this line adds. |
| `list_price_paise` | bigint (paise) | Yes |  | The price of this line. |
| `discount_paise` | bigint (paise) | Yes |  | Its share of the promo discount. |
| `amount_paise` | bigint (paise) | Yes |  | What is paid for it. |
| `period_start` | timestamptz | No |  | Where the paid period started, filled when applied. |
| `period_end` | timestamptz | No |  | Where it ends, filled when applied. |
| `created_at` | timestamptz | Yes |  | When this row was created. |

### subscription_refunds

Append-only record of money handed back for a subscription payment.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant. |
| `payment_id` | uuid | Yes | FK → `subscription_payments` | The payment. |
| `amount_paise` | bigint (paise) | Yes |  | The amount refunded. |
| `reason` | text | Yes |  | Why. |
| `provider_refund_id` | text | No |  | The provider's refund. Unique per payment. |
| `created_at` | timestamptz | Yes |  | When it was recorded. |

### promo_codes

Promo codes a Super Admin manages. A code is a temporary offer applied to one payment, never a permanent price.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `code` | text | Yes |  | The code, in capitals. Unique. |
| `description` | text | No |  | A note for the Super Admin. |
| `discount_type` | text | Yes |  | percent or amount. |
| `percent_bp` | integer | No |  | Percentage in basis points when percent. |
| `amount_paise` | bigint (paise) | No |  | Fixed amount when amount. |
| `product_slugs` | _text[] | Yes |  | Products it applies to. Empty means all. |
| `first_payment_only` | boolean | Yes |  | Only for a restaurant that has not paid before. |
| `valid_from` | timestamptz | No |  | When it starts. |
| `valid_until` | timestamptz | No |  | When it ends. |
| `max_redemptions` | integer | No |  | Most times it can be used across restaurants. |
| `per_org_limit` | integer | Yes |  | Most times one restaurant can use it. |
| `active` | boolean | Yes |  | Whether it works. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

### promo_redemptions

Which payment used which code, and what it took off. Written only when the payment is confirmed.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant. |
| `promo_code_id` | uuid | Yes | FK → `promo_codes` | The code. |
| `payment_id` | uuid | Yes | FK → `subscription_payments` | The payment. |
| `discount_paise` | bigint (paise) | Yes |  | What it took off. |
| `created_at` | timestamptz | Yes |  | When it was used. |

### billing_notices

Which reminders and warnings have been sent, so each goes out exactly once however often the daily sweep runs.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant. |
| `dedupe_key` | text | Yes |  | Names one notice for one period. Unique per restaurant. |
| `kind` | text | Yes |  | The kind of notice. |
| `created_at` | timestamptz | Yes |  | When it was sent. |

### staff_pins

The PIN a team member uses to take over a shared device. Only a salted hash is stored. Five wrong tries lock it for 15 minutes.

| Column | Type | Required | Key | What it is for |
|---|---|---|---|---|
| `id` | uuid | Yes | PK | Unique ID of this row. |
| `organization_id` | uuid | Yes | FK → `organizations` | The restaurant. |
| `user_id` | uuid | Yes | FK → `users` | The team member. |
| `pin_hash` | text | Yes |  | Salted scrypt hash of the PIN. |
| `failed_attempts` | integer | Yes |  | Wrong tries since the last success. |
| `locked_until` | timestamptz | No |  | When the lock ends. |
| `set_by` | uuid | No | FK → `users` | Who set it. |
| `created_at` | timestamptz | Yes |  | When this row was created. |
| `updated_at` | timestamptz | Yes |  | When this row was last changed. |

