CREATE TABLE "subscription_autopay" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"provider_plan_id" text,
	"provider_subscription_id" text,
	"status" text DEFAULT 'created' NOT NULL,
	"idempotency_key" text NOT NULL,
	"period_days" integer DEFAULT 30 NOT NULL,
	"amount_paise" bigint NOT NULL,
	"lines" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"charge_count" integer DEFAULT 0 NOT NULL,
	"next_charge_at" timestamp with time zone,
	"cancel_requested_at" timestamp with time zone,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscription_autopay_status_chk" CHECK ("subscription_autopay"."status" in ('created', 'authenticated', 'active', 'pending', 'halted', 'cancelled', 'completed')),
	CONSTRAINT "subscription_autopay_amount_chk" CHECK ("subscription_autopay"."amount_paise" > 0 and "subscription_autopay"."period_days" > 0 and "subscription_autopay"."charge_count" >= 0)
);
--> statement-breakpoint
ALTER TABLE "subscription_autopay" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "subscription_autopay" ADD CONSTRAINT "subscription_autopay_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "subscription_autopay_idem_uq" ON "subscription_autopay" USING btree ("organization_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "subscription_autopay_provider_sub_uq" ON "subscription_autopay" USING btree ("provider","provider_subscription_id") WHERE "subscription_autopay"."provider_subscription_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "subscription_autopay_live_uq" ON "subscription_autopay" USING btree ("organization_id") WHERE "subscription_autopay"."status" in ('created', 'authenticated', 'active', 'pending');--> statement-breakpoint
CREATE INDEX "subscription_autopay_org_idx" ON "subscription_autopay" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE POLICY "subscription_autopay_tenant" ON "subscription_autopay" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "subscription_autopay_system" ON "subscription_autopay" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
CREATE POLICY "subscription_autopay_platform" ON "subscription_autopay" AS PERMISSIVE FOR ALL TO "kaleva_platform" USING (true) WITH CHECK (true);