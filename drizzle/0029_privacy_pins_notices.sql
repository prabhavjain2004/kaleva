CREATE TABLE "staff_pins" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"pin_hash" text NOT NULL,
	"failed_attempts" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"set_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "staff_pins" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "billing_notices" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"dedupe_key" text NOT NULL,
	"kind" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "billing_notices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "customer_consents" DROP CONSTRAINT "customer_consents_purpose_chk";--> statement-breakpoint
ALTER TABLE "staff_pins" ADD CONSTRAINT "staff_pins_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_pins" ADD CONSTRAINT "staff_pins_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_pins" ADD CONSTRAINT "staff_pins_set_by_users_id_fk" FOREIGN KEY ("set_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_notices" ADD CONSTRAINT "billing_notices_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "staff_pins_org_user_uq" ON "staff_pins" USING btree ("organization_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "billing_notices_key_uq" ON "billing_notices" USING btree ("organization_id","dedupe_key");--> statement-breakpoint
ALTER TABLE "customer_consents" ADD CONSTRAINT "customer_consents_purpose_chk" CHECK ("customer_consents"."purpose" in ('marketing_sms', 'marketing_whatsapp', 'marketing_email', 'receipt_whatsapp', 'loyalty'));--> statement-breakpoint
CREATE POLICY "staff_pins_tenant" ON "staff_pins" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "billing_notices_tenant" ON "billing_notices" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "billing_notices_system" ON "billing_notices" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
CREATE POLICY "billing_notices_platform" ON "billing_notices" AS PERMISSIVE FOR ALL TO "kaleva_platform" USING (true) WITH CHECK (true);
--> statement-breakpoint
-- Restaurants the old dunning job suspended for non-payment are lifted: access now follows the paid-through dates, and only the platform suspends.
UPDATE "organizations" SET "status" = 'active', "updated_at" = now() WHERE "status" = 'suspended' AND "id" IN (SELECT "organization_id" FROM "subscriptions" WHERE "suspended_by" = 'billing');--> statement-breakpoint
UPDATE "subscriptions" SET "suspended_by" = NULL WHERE "suspended_by" = 'billing';
