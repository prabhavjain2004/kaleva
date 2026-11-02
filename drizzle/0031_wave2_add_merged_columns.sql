CREATE TABLE "counters" (
	"key" text PRIMARY KEY NOT NULL,
	"organization_id" uuid,
	"branch_id" uuid,
	"kind" text NOT NULL,
	"period" text DEFAULT '' NOT NULL,
	"value" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "counters_kind_chk" CHECK ("counters"."kind" in ('order_number', 'order_token', 'invoice', 'purchase_order', 'service_invoice')),
	CONSTRAINT "counters_value_chk" CHECK ("counters"."value" >= 0)
);
--> statement-breakpoint
ALTER TABLE "counters" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "permission_sets" ADD COLUMN "permissions" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD COLUMN "entity_name" text;--> statement-breakpoint
ALTER TABLE "menu_categories" ADD COLUMN "translations" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "menu_items" ADD COLUMN "translations" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_payments" ADD COLUMN "lines" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "branch_settings" ADD COLUMN "weekly_hours" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "branch_settings" ADD COLUMN "special_hours" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "branch_settings" ADD COLUMN "reset_sold_out_daily" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "branch_settings" ADD COLUMN "service_charge_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "branch_settings" ADD COLUMN "service_charge_rate_bp" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "branch_settings" ADD COLUMN "service_charge_taxable" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "onboarding" jsonb;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "allow_negative_stock" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "purchase_approval_above_paise" bigint;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "expense_approval_above_paise" bigint;--> statement-breakpoint
ALTER TABLE "counters" ADD CONSTRAINT "counters_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "counters" ADD CONSTRAINT "counters_branch_org_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "counters_org_idx" ON "counters" USING btree ("organization_id");--> statement-breakpoint
ALTER TABLE "branch_settings" ADD CONSTRAINT "branch_settings_service_charge_chk" CHECK ("branch_settings"."service_charge_rate_bp" between 0 and 3000);--> statement-breakpoint
CREATE POLICY "counters_tenant" ON "counters" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "counters_system" ON "counters" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
CREATE POLICY "counters_platform" ON "counters" AS PERMISSIVE FOR ALL TO "kaleva_platform" USING (organization_id is null) WITH CHECK (organization_id is null);--> statement-breakpoint
-- Wave 2 data copy (issue #88). Existing rows move into their new homes before the old tables are dropped by the next migration.
-- Every outlet gets a settings row first, so hours, service charge and the daily reset always have somewhere to go.
INSERT INTO "branch_settings" ("branch_id", "organization_id") SELECT b."id", b."organization_id" FROM "branches" b WHERE NOT EXISTS (SELECT 1 FROM "branch_settings" s WHERE s."branch_id" = b."id");--> statement-breakpoint
UPDATE "branch_settings" s SET "weekly_hours" = COALESCE((SELECT jsonb_agg(jsonb_build_object('weekday', h."weekday", 'opensAt', h."opens_at", 'closesAt', h."closes_at") ORDER BY h."weekday", h."opens_at") FROM "branch_hours" h WHERE h."branch_id" = s."branch_id"), '[]'::jsonb);--> statement-breakpoint
UPDATE "branch_settings" s SET "special_hours" = COALESCE((SELECT jsonb_agg(jsonb_build_object('date', d."date", 'closed', d."closed", 'opensAt', d."opens_at", 'closesAt', d."closes_at", 'note', d."note") ORDER BY d."date") FROM "branch_special_hours" d WHERE d."branch_id" = s."branch_id"), '[]'::jsonb);--> statement-breakpoint
UPDATE "branch_settings" s SET "reset_sold_out_daily" = m."reset_sold_out_daily" FROM "branch_menu_settings" m WHERE m."branch_id" = s."branch_id";--> statement-breakpoint
UPDATE "branch_settings" s SET "service_charge_enabled" = c."enabled", "service_charge_rate_bp" = c."rate_bp", "service_charge_taxable" = c."taxable" FROM "service_charge_settings" c WHERE c."branch_id" = s."branch_id";--> statement-breakpoint
UPDATE "organizations" o SET "allow_negative_stock" = b."allow_negative_stock", "purchase_approval_above_paise" = b."purchase_approval_above_paise", "expense_approval_above_paise" = b."expense_approval_above_paise" FROM "back_office_settings" b WHERE b."organization_id" = o."id";--> statement-breakpoint
UPDATE "organizations" o SET "onboarding" = jsonb_build_object('steps', p."steps", 'currentStep', p."current_step", 'startedAt', to_char(p."started_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'completedAt', to_char(p."completed_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'viewed', COALESCE((SELECT jsonb_agg(DISTINCT e."step") FROM "onboarding_events" e WHERE e."organization_id" = o."id" AND e."event" = 'viewed'), '[]'::jsonb), 'updatedAt', to_char(p."updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) FROM "onboarding_progress" p WHERE p."organization_id" = o."id";--> statement-breakpoint
INSERT INTO "counters" ("key", "organization_id", "branch_id", "kind", "period", "value") SELECT 'order_number:' || c."organization_id" || ':' || c."branch_id" || ':' || c."business_date"::text, c."organization_id", c."branch_id", 'order_number', c."business_date"::text, c."last_number" FROM "branch_counters" c ON CONFLICT ("key") DO NOTHING;--> statement-breakpoint
INSERT INTO "counters" ("key", "organization_id", "branch_id", "kind", "period", "value") SELECT 'order_token:' || c."organization_id" || ':' || c."branch_id" || ':' || c."business_date"::text, c."organization_id", c."branch_id", 'order_token', c."business_date"::text, c."last_token" FROM "branch_counters" c ON CONFLICT ("key") DO NOTHING;--> statement-breakpoint
INSERT INTO "counters" ("key", "organization_id", "branch_id", "kind", "period", "value") SELECT 'invoice:' || i."organization_id" || ':' || i."branch_id" || ':' || i."financial_year", i."organization_id", i."branch_id", 'invoice', i."financial_year", i."last_sequence" FROM "invoice_sequences" i ON CONFLICT ("key") DO NOTHING;--> statement-breakpoint
INSERT INTO "counters" ("key", "organization_id", "branch_id", "kind", "period", "value") SELECT 'purchase_order:' || p."organization_id" || ':-:', p."organization_id", NULL, 'purchase_order', '', p."last_number" FROM "purchase_order_counters" p ON CONFLICT ("key") DO NOTHING;--> statement-breakpoint
INSERT INTO "counters" ("key", "organization_id", "branch_id", "kind", "period", "value") SELECT 'service_invoice:-:-:' || s."financial_year", NULL, NULL, 'service_invoice', s."financial_year", s."last_sequence" FROM "service_invoice_sequences" s ON CONFLICT ("key") DO NOTHING;--> statement-breakpoint
UPDATE "menu_items" i SET "translations" = COALESCE((SELECT jsonb_object_agg(t."locale", jsonb_build_object('name', t."name", 'description', t."description")) FROM "menu_item_translations" t WHERE t."item_id" = i."id"), '{}'::jsonb);--> statement-breakpoint
UPDATE "menu_categories" c SET "translations" = COALESCE((SELECT jsonb_object_agg(t."locale", jsonb_build_object('name', t."name")) FROM "menu_category_translations" t WHERE t."category_id" = c."id"), '{}'::jsonb);--> statement-breakpoint
UPDATE "permission_sets" p SET "permissions" = COALESCE((SELECT array_agg(i."permission" ORDER BY i."permission") FROM "permission_set_items" i WHERE i."permission_set_id" = p."id"), '{}'::text[]);--> statement-breakpoint
UPDATE "subscription_payments" p SET "lines" = COALESCE((SELECT jsonb_agg(jsonb_build_object('branchId', l."branch_id", 'productId', l."product_id", 'productSlug', l."product_slug", 'productName', l."product_name", 'branchName', l."branch_name", 'days', l."days", 'listPricePaise', l."list_price_paise", 'discountPaise', l."discount_paise", 'amountPaise', l."amount_paise", 'periodStart', to_char(l."period_start" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'periodEnd', to_char(l."period_end" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) ORDER BY l."created_at", l."id") FROM "subscription_payment_lines" l WHERE l."payment_id" = p."id"), '[]'::jsonb);--> statement-breakpoint
INSERT INTO "idempotency_records" ("id", "scope", "key", "request_hash", "expires_at") SELECT n."id", 'billing_notice:' || n."organization_id", n."dedupe_key", n."kind", now() + interval '400 days' FROM "billing_notices" n ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "audit_logs" ("id", "occurred_at", "organization_id", "branch_id", "actor_type", "actor_id", "action", "entity_type", "entity_id", "entity_name", "before", "after") SELECT m."id", m."occurred_at", m."organization_id", m."branch_id", 'staff', m."actor_id"::text, 'menu.' || m."action", 'menu_' || m."entity_type", m."entity_id"::text, m."entity_name", m."before", m."after" FROM "menu_change_log" m ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "audit_logs" ("id", "occurred_at", "organization_id", "branch_id", "actor_type", "actor_id", "action", "entity_type", "entity_id", "before", "after", "reason") SELECT r."id", r."created_at", r."organization_id", r."branch_id", 'staff', r."revised_by"::text, 'order.revised', 'order', r."order_id"::text, jsonb_build_object('lines', r."previous_lines", 'totals', r."previous_totals"), jsonb_build_object('revisionNumber', r."revision_number", 'noteToCustomer', r."note_to_customer"), r."reason" FROM "order_revisions" r ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "audit_logs" ("id", "occurred_at", "organization_id", "branch_id", "actor_type", "action", "entity_type", "entity_id", "entity_name", "after") SELECT e."id", e."created_at", e."organization_id", e."branch_id", e."actor_type", 'entitlement_event.' || e."type", 'branch_entitlement', e."branch_id"::text, e."product_slug", jsonb_build_object('detail', e."detail", 'paymentId', e."payment_id") FROM "entitlement_events" e ON CONFLICT DO NOTHING;
