CREATE TABLE "billing_accounts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"payment_preference" text DEFAULT 'prepaid' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_accounts_pref_chk" CHECK ("billing_accounts"."payment_preference" in ('prepaid', 'autopay'))
);
--> statement-breakpoint
ALTER TABLE "billing_accounts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "branch_entitlements" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"source" text DEFAULT 'trial' NOT NULL,
	"trial_ends_at" timestamp with time zone,
	"paid_through" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "branch_entitlements_source_chk" CHECK ("branch_entitlements"."source" in ('trial', 'paid', 'granted'))
);
--> statement-breakpoint
ALTER TABLE "branch_entitlements" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "entitlement_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"branch_id" uuid,
	"product_slug" text NOT NULL,
	"type" text NOT NULL,
	"detail" text,
	"payment_id" uuid,
	"actor_type" text DEFAULT 'system' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entitlement_events_type_chk" CHECK ("entitlement_events"."type" in ('trial_started', 'trial_extended', 'activated', 'renewed', 'granted', 'deactivated', 'reactivated', 'expired', 'refunded'))
);
--> statement-breakpoint
ALTER TABLE "entitlement_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mandate_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"mandate_id" uuid NOT NULL,
	"type" text NOT NULL,
	"detail" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mandate_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mandates" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"provider_mandate_id" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"max_amount_paise" bigint NOT NULL,
	"authorised_at" timestamp with time zone,
	"authorised_by_user_id" uuid,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"last_failure_at" timestamp with time zone,
	"last_failure_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mandates_status_chk" CHECK ("mandates"."status" in ('pending', 'active', 'paused', 'cancelled', 'failed')),
	CONSTRAINT "mandates_max_chk" CHECK ("mandates"."max_amount_paise" > 0)
);
--> statement-breakpoint
ALTER TABLE "mandates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "promo_codes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"description" text,
	"discount_type" text NOT NULL,
	"percent_bp" integer,
	"amount_paise" bigint,
	"product_slugs" text[] DEFAULT '{}'::text[] NOT NULL,
	"first_payment_only" boolean DEFAULT false NOT NULL,
	"valid_from" timestamp with time zone,
	"valid_until" timestamp with time zone,
	"max_redemptions" integer,
	"per_org_limit" integer DEFAULT 1 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "promo_codes_type_chk" CHECK ("promo_codes"."discount_type" in ('percent', 'amount')),
	CONSTRAINT "promo_codes_value_chk" CHECK (("promo_codes"."discount_type" = 'percent' and "promo_codes"."percent_bp" between 1 and 10000 and "promo_codes"."amount_paise" is null) or ("promo_codes"."discount_type" = 'amount' and "promo_codes"."amount_paise" > 0 and "promo_codes"."percent_bp" is null)),
	CONSTRAINT "promo_codes_limits_chk" CHECK (("promo_codes"."max_redemptions" is null or "promo_codes"."max_redemptions" >= 1) and "promo_codes"."per_org_limit" >= 1)
);
--> statement-breakpoint
CREATE TABLE "promo_redemptions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"promo_code_id" uuid NOT NULL,
	"payment_id" uuid NOT NULL,
	"discount_paise" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "promo_redemptions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "subscription_payment_lines" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"payment_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"product_slug" text NOT NULL,
	"product_name" text NOT NULL,
	"branch_name" text NOT NULL,
	"days" integer NOT NULL,
	"list_price_paise" bigint NOT NULL,
	"discount_paise" bigint DEFAULT 0 NOT NULL,
	"amount_paise" bigint NOT NULL,
	"period_start" timestamp with time zone,
	"period_end" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscription_payment_lines_days_chk" CHECK ("subscription_payment_lines"."days" >= 1)
);
--> statement-breakpoint
ALTER TABLE "subscription_payment_lines" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "subscription_payments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"provider_order_id" text,
	"provider_payment_id" text,
	"method" text DEFAULT 'upi' NOT NULL,
	"status" text DEFAULT 'created' NOT NULL,
	"mandate_id" uuid,
	"idempotency_key" text NOT NULL,
	"list_total_paise" bigint NOT NULL,
	"discount_paise" bigint DEFAULT 0 NOT NULL,
	"total_paise" bigint NOT NULL,
	"promo_code_id" uuid,
	"promo_code" text,
	"refunded_paise" bigint DEFAULT 0 NOT NULL,
	"failure_reason" text,
	"paid_at" timestamp with time zone,
	"applied_at" timestamp with time zone,
	"invoice_id" uuid,
	"created_by_user_id" uuid,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscription_payments_method_chk" CHECK ("subscription_payments"."method" in ('upi', 'autopay', 'manual')),
	CONSTRAINT "subscription_payments_status_chk" CHECK ("subscription_payments"."status" in ('created', 'pending', 'succeeded', 'failed', 'refunded', 'partially_refunded')),
	CONSTRAINT "subscription_payments_amounts_chk" CHECK ("subscription_payments"."total_paise" >= 0 and "subscription_payments"."discount_paise" >= 0 and "subscription_payments"."refunded_paise" >= 0)
);
--> statement-breakpoint
ALTER TABLE "subscription_payments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "subscription_refunds" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"payment_id" uuid NOT NULL,
	"amount_paise" bigint NOT NULL,
	"reason" text NOT NULL,
	"provider_refund_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscription_refunds_amount_chk" CHECK ("subscription_refunds"."amount_paise" > 0)
);
--> statement-breakpoint
ALTER TABLE "subscription_refunds" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "plan_prices" DROP CONSTRAINT "plan_prices_cycle_chk";--> statement-breakpoint
DROP INDEX "plan_prices_plan_cycle_uq";--> statement-breakpoint
ALTER TABLE "plan_prices" ALTER COLUMN "billing_cycle" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "plan_prices" ADD COLUMN "duration_days" integer DEFAULT 30 NOT NULL;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "kind" text DEFAULT 'core' NOT NULL;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "sellable" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "sort_order" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE "plan_prices" SET "duration_days" = CASE WHEN "billing_cycle" = 'annual' THEN 360 ELSE 30 END;--> statement-breakpoint
ALTER TABLE "billing_accounts" ADD CONSTRAINT "billing_accounts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_entitlements" ADD CONSTRAINT "branch_entitlements_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_entitlements" ADD CONSTRAINT "branch_entitlements_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_entitlements" ADD CONSTRAINT "branch_entitlements_product_id_plans_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."plans"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entitlement_events" ADD CONSTRAINT "entitlement_events_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mandate_events" ADD CONSTRAINT "mandate_events_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mandate_events" ADD CONSTRAINT "mandate_events_mandate_id_mandates_id_fk" FOREIGN KEY ("mandate_id") REFERENCES "public"."mandates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mandates" ADD CONSTRAINT "mandates_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promo_redemptions" ADD CONSTRAINT "promo_redemptions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promo_redemptions" ADD CONSTRAINT "promo_redemptions_promo_code_id_promo_codes_id_fk" FOREIGN KEY ("promo_code_id") REFERENCES "public"."promo_codes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promo_redemptions" ADD CONSTRAINT "promo_redemptions_payment_id_subscription_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."subscription_payments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_payment_lines" ADD CONSTRAINT "subscription_payment_lines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_payment_lines" ADD CONSTRAINT "subscription_payment_lines_payment_id_subscription_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."subscription_payments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_payment_lines" ADD CONSTRAINT "subscription_payment_lines_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_payment_lines" ADD CONSTRAINT "subscription_payment_lines_product_id_plans_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."plans"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_mandate_id_mandates_id_fk" FOREIGN KEY ("mandate_id") REFERENCES "public"."mandates"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_promo_code_id_promo_codes_id_fk" FOREIGN KEY ("promo_code_id") REFERENCES "public"."promo_codes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_refunds" ADD CONSTRAINT "subscription_refunds_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_refunds" ADD CONSTRAINT "subscription_refunds_payment_id_subscription_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."subscription_payments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "billing_accounts_org_uq" ON "billing_accounts" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "branch_entitlements_branch_product_uq" ON "branch_entitlements" USING btree ("branch_id","product_id");--> statement-breakpoint
CREATE INDEX "branch_entitlements_org_idx" ON "branch_entitlements" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "entitlement_events_org_idx" ON "entitlement_events" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "mandate_events_mandate_idx" ON "mandate_events" USING btree ("mandate_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "mandates_provider_ref_uq" ON "mandates" USING btree ("provider","provider_mandate_id") WHERE "mandates"."provider_mandate_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "mandates_one_live_uq" ON "mandates" USING btree ("organization_id") WHERE "mandates"."status" in ('pending', 'active', 'paused');--> statement-breakpoint
CREATE UNIQUE INDEX "promo_codes_code_uq" ON "promo_codes" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "promo_redemptions_payment_uq" ON "promo_redemptions" USING btree ("promo_code_id","payment_id");--> statement-breakpoint
CREATE INDEX "promo_redemptions_org_idx" ON "promo_redemptions" USING btree ("organization_id","promo_code_id");--> statement-breakpoint
CREATE INDEX "subscription_payment_lines_payment_idx" ON "subscription_payment_lines" USING btree ("payment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "subscription_payments_idem_uq" ON "subscription_payments" USING btree ("organization_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "subscription_payments_provider_payment_uq" ON "subscription_payments" USING btree ("provider","provider_payment_id") WHERE "subscription_payments"."provider_payment_id" is not null;--> statement-breakpoint
CREATE INDEX "subscription_payments_org_idx" ON "subscription_payments" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "subscription_payments_order_idx" ON "subscription_payments" USING btree ("provider","provider_order_id");--> statement-breakpoint
CREATE INDEX "subscription_refunds_payment_idx" ON "subscription_refunds" USING btree ("payment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "subscription_refunds_provider_uq" ON "subscription_refunds" USING btree ("payment_id","provider_refund_id") WHERE "subscription_refunds"."provider_refund_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "plan_prices_plan_duration_uq" ON "plan_prices" USING btree ("plan_id","duration_days");--> statement-breakpoint
ALTER TABLE "plan_prices" ADD CONSTRAINT "plan_prices_duration_chk" CHECK ("plan_prices"."duration_days" between 1 and 3660);--> statement-breakpoint
ALTER TABLE "plan_prices" ADD CONSTRAINT "plan_prices_amount_chk" CHECK ("plan_prices"."price_paise" >= 0);--> statement-breakpoint
ALTER TABLE "plans" ADD CONSTRAINT "plans_kind_chk" CHECK ("plans"."kind" in ('core', 'addon'));--> statement-breakpoint
CREATE POLICY "billing_accounts_tenant" ON "billing_accounts" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "billing_accounts_system" ON "billing_accounts" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
CREATE POLICY "billing_accounts_platform" ON "billing_accounts" AS PERMISSIVE FOR ALL TO "kaleva_platform" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "branch_entitlements_tenant" ON "branch_entitlements" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "branch_entitlements_system" ON "branch_entitlements" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
CREATE POLICY "branch_entitlements_platform" ON "branch_entitlements" AS PERMISSIVE FOR ALL TO "kaleva_platform" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "entitlement_events_tenant" ON "entitlement_events" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "entitlement_events_system" ON "entitlement_events" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
CREATE POLICY "entitlement_events_platform" ON "entitlement_events" AS PERMISSIVE FOR ALL TO "kaleva_platform" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "mandate_events_tenant" ON "mandate_events" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "mandate_events_system" ON "mandate_events" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
CREATE POLICY "mandate_events_platform" ON "mandate_events" AS PERMISSIVE FOR ALL TO "kaleva_platform" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "mandates_tenant" ON "mandates" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "mandates_system" ON "mandates" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
CREATE POLICY "mandates_platform" ON "mandates" AS PERMISSIVE FOR ALL TO "kaleva_platform" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "promo_redemptions_tenant" ON "promo_redemptions" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "promo_redemptions_system" ON "promo_redemptions" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
CREATE POLICY "promo_redemptions_platform" ON "promo_redemptions" AS PERMISSIVE FOR ALL TO "kaleva_platform" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "subscription_payment_lines_tenant" ON "subscription_payment_lines" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "subscription_payment_lines_system" ON "subscription_payment_lines" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
CREATE POLICY "subscription_payment_lines_platform" ON "subscription_payment_lines" AS PERMISSIVE FOR ALL TO "kaleva_platform" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "subscription_payments_tenant" ON "subscription_payments" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "subscription_payments_system" ON "subscription_payments" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
CREATE POLICY "subscription_payments_platform" ON "subscription_payments" AS PERMISSIVE FOR ALL TO "kaleva_platform" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "subscription_refunds_tenant" ON "subscription_refunds" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "subscription_refunds_system" ON "subscription_refunds" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
CREATE POLICY "subscription_refunds_platform" ON "subscription_refunds" AS PERMISSIVE FOR ALL TO "kaleva_platform" USING (true) WITH CHECK (true);
--> statement-breakpoint
-- Seed the catalogue (the Super Admin edits all of this afterwards: names, descriptions, prices, what can be sold).
INSERT INTO "plans" ("id", "name", "slug", "description", "active", "kind", "sellable", "sort_order", "features") VALUES
  (gen_random_uuid(), 'Kaleva POS', 'kaleva-pos', 'Everything you need to run your restaurant: orders, tables, kitchen, billing and reports. Unlimited waiters, orders and tables.', true, 'core', true, 0, '{}'),
  (gen_random_uuid(), 'Inventory', 'inventory', 'Ingredients, recipes, automatic stock deduction, suppliers and purchase orders.', true, 'addon', true, 10, '{}'),
  (gen_random_uuid(), 'CRM', 'crm', 'Customer retention and marketing. Not available yet.', true, 'addon', false, 20, '{}')
ON CONFLICT ("slug") DO NOTHING;--> statement-breakpoint
INSERT INTO "plan_prices" ("id", "plan_id", "billing_cycle", "duration_days", "price_paise", "currency", "active")
SELECT gen_random_uuid(), p."id", NULL, d."days",
  (CASE p."slug" WHEN 'kaleva-pos' THEN 49900 WHEN 'inventory' THEN 9900 ELSE 29900 END) * d."days" / 30, 'INR', true
FROM "plans" p CROSS JOIN (VALUES (30), (90), (180), (360)) AS d("days")
WHERE p."slug" IN ('kaleva-pos', 'inventory', 'crm')
ON CONFLICT ("plan_id", "duration_days") DO NOTHING;--> statement-breakpoint
-- The old tiers are retired but kept, so history and invoices still point at them.
UPDATE "plans" SET "active" = false, "sellable" = false WHERE "slug" IN ('starter', 'growth', 'enterprise');--> statement-breakpoint
UPDATE "plan_prices" SET "active" = false WHERE "plan_id" IN (SELECT "id" FROM "plans" WHERE "slug" IN ('starter', 'growth', 'enterprise'));--> statement-breakpoint
-- Every outlet that exists today gets its entitlements, so nobody loses access when this ships.
-- A restaurant with a subscription keeps its paid-through date (or trial end). One without gets a fresh trial.
INSERT INTO "branch_entitlements" ("id", "organization_id", "branch_id", "product_id", "source", "trial_ends_at", "paid_through")
SELECT gen_random_uuid(), b."organization_id", b."id", core."id",
  CASE WHEN s."id" IS NULL OR s."status" = 'trial' THEN 'trial' ELSE 'paid' END,
  CASE WHEN s."id" IS NULL THEN now() + interval '14 days' WHEN s."status" = 'trial' THEN coalesce(s."trial_ends_at", s."current_period_end") ELSE NULL END,
  CASE WHEN s."id" IS NOT NULL AND s."status" <> 'trial' THEN s."current_period_end" ELSE NULL END
FROM "branches" b
JOIN "organizations" o ON o."id" = b."organization_id" AND o."status" <> 'deleted'
JOIN "plans" core ON core."slug" = 'kaleva-pos'
LEFT JOIN "subscriptions" s ON s."organization_id" = b."organization_id"
WHERE b."status" = 'active'
ON CONFLICT ("branch_id", "product_id") DO NOTHING;--> statement-breakpoint
-- Inventory carries over for restaurants that were on a plan that included it, and for trials (trial add-ons are configurable).
INSERT INTO "branch_entitlements" ("id", "organization_id", "branch_id", "product_id", "source", "trial_ends_at", "paid_through")
SELECT gen_random_uuid(), b."organization_id", b."id", inv."id",
  CASE WHEN s."id" IS NULL OR s."status" = 'trial' THEN 'trial' ELSE 'paid' END,
  CASE WHEN s."id" IS NULL THEN now() + interval '14 days' WHEN s."status" = 'trial' THEN coalesce(s."trial_ends_at", s."current_period_end") ELSE NULL END,
  CASE WHEN s."id" IS NOT NULL AND s."status" <> 'trial' THEN s."current_period_end" ELSE NULL END
FROM "branches" b
JOIN "organizations" o ON o."id" = b."organization_id" AND o."status" <> 'deleted'
JOIN "plans" inv ON inv."slug" = 'inventory'
LEFT JOIN "subscriptions" s ON s."organization_id" = b."organization_id"
LEFT JOIN "plans" old ON old."id" = s."plan_id"
WHERE b."status" = 'active' AND (s."id" IS NULL OR s."status" = 'trial' OR 'inventory' = ANY (old."features"))
ON CONFLICT ("branch_id", "product_id") DO NOTHING;--> statement-breakpoint
UPDATE "subscriptions" SET "plan_id" = (SELECT "id" FROM "plans" WHERE "slug" = 'kaleva-pos');
