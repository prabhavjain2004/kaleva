CREATE TABLE "online_payment_attempts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"bill_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"provider_order_id" text NOT NULL,
	"provider_payment_id" text,
	"amount_paise" bigint NOT NULL,
	"status" text DEFAULT 'created' NOT NULL,
	"payment_id" uuid,
	"failure_reason" text,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "online_attempts_status_chk" CHECK ("online_payment_attempts"."status" in ('created', 'paid', 'failed', 'expired')),
	CONSTRAINT "online_attempts_amount_chk" CHECK ("online_payment_attempts"."amount_paise" > 0)
);
--> statement-breakpoint
ALTER TABLE "online_payment_attempts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "export_jobs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"requested_by_user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"params" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"file_name" text,
	"content_type" text,
	"size_bytes" integer,
	"content" "bytea",
	"error" text,
	"expires_at" timestamp with time zone,
	"ready_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "export_jobs_kind_chk" CHECK ("export_jobs"."kind" in ('tenant_data', 'report_csv')),
	CONSTRAINT "export_jobs_status_chk" CHECK ("export_jobs"."status" in ('queued', 'running', 'ready', 'failed', 'expired'))
);
--> statement-breakpoint
ALTER TABLE "export_jobs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "email_jobs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"template" text NOT NULL,
	"audience" text NOT NULL,
	"user_id" uuid,
	"category" text NOT NULL,
	"payload" jsonb NOT NULL,
	"dedupe_key" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"delivered_to" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sent_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_jobs_status_chk" CHECK ("email_jobs"."status" in ('queued', 'sending', 'sent', 'failed', 'skipped')),
	CONSTRAINT "email_jobs_audience_chk" CHECK ("email_jobs"."audience" in ('org_admins', 'user')),
	CONSTRAINT "email_jobs_category_chk" CHECK ("email_jobs"."category" in ('critical', 'digest')),
	CONSTRAINT "email_jobs_user_chk" CHECK ("email_jobs"."audience" <> 'user' or "email_jobs"."user_id" is not null)
);
--> statement-breakpoint
ALTER TABLE "email_jobs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "email_unsubscribes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"email_hash" text NOT NULL,
	"category" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_unsubscribes_category_chk" CHECK ("email_unsubscribes"."category" = 'digest')
);
--> statement-breakpoint
ALTER TABLE "email_unsubscribes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "service_invoice_sequences" (
	"financial_year" text PRIMARY KEY NOT NULL,
	"last_sequence" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "service_invoice_sequences" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "payments" DROP CONSTRAINT "payments_method_chk";--> statement-breakpoint
ALTER TABLE "organizations" DROP CONSTRAINT "organizations_status_chk";--> statement-breakpoint
ALTER TABLE "subscription_invoices" ADD COLUMN "subtotal_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_invoices" ADD COLUMN "tax_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_invoices" ADD COLUMN "tax_rate_bp" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_invoices" ADD COLUMN "description" text DEFAULT 'Kaleva subscription' NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_invoices" ADD COLUMN "provider_payment_id" text;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "status_changed_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "notice_sent_for" text;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "suspended_by" text;--> statement-breakpoint
ALTER TABLE "online_payment_attempts" ADD CONSTRAINT "online_payment_attempts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_payment_attempts" ADD CONSTRAINT "online_payment_attempts_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_payment_attempts" ADD CONSTRAINT "online_payment_attempts_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_payment_attempts" ADD CONSTRAINT "online_attempts_branch_org_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "export_jobs" ADD CONSTRAINT "export_jobs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_jobs" ADD CONSTRAINT "email_jobs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_unsubscribes" ADD CONSTRAINT "email_unsubscribes_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "online_attempts_provider_order_uq" ON "online_payment_attempts" USING btree ("provider","provider_order_id");--> statement-breakpoint
CREATE INDEX "online_attempts_bill_idx" ON "online_payment_attempts" USING btree ("bill_id");--> statement-breakpoint
CREATE INDEX "export_jobs_org_idx" ON "export_jobs" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "export_jobs_due_idx" ON "export_jobs" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "email_jobs_dedupe_uq" ON "email_jobs" USING btree ("dedupe_key");--> statement-breakpoint
CREATE INDEX "email_jobs_due_idx" ON "email_jobs" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "email_jobs_org_idx" ON "email_jobs" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "email_unsubscribes_uq" ON "email_unsubscribes" USING btree ("organization_id","email_hash","category");--> statement-breakpoint
CREATE UNIQUE INDEX "bills_invoice_number_uq" ON "bills" USING btree ("organization_id","invoice_number") WHERE "bills"."invoice_number" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "subscription_invoices_provider_payment_uq" ON "subscription_invoices" USING btree ("organization_id","provider_payment_id") WHERE "subscription_invoices"."provider_payment_id" is not null;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_method_chk" CHECK ("payments"."method" in ('cash', 'upi_manual', 'card_manual', 'other', 'online'));--> statement-breakpoint
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_suspended_by_chk" CHECK ("subscriptions"."suspended_by" is null or "subscriptions"."suspended_by" in ('billing', 'platform'));--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_status_chk" CHECK ("organizations"."status" in ('active', 'suspended', 'pending_deletion', 'deleted'));--> statement-breakpoint
CREATE POLICY "subscription_invoices_system" ON "subscription_invoices" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
CREATE POLICY "subscriptions_system" ON "subscriptions" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
CREATE POLICY "tenant_deletions_system" ON "tenant_deletions" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
CREATE POLICY "usage_records_system" ON "usage_records" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
CREATE POLICY "online_payment_attempts_branch" ON "online_payment_attempts" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end)) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end));--> statement-breakpoint
CREATE POLICY "online_payment_attempts_system" ON "online_payment_attempts" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
CREATE POLICY "online_payment_attempts_platform_read" ON "online_payment_attempts" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "export_jobs_tenant" ON "export_jobs" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "export_jobs_system" ON "export_jobs" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
CREATE POLICY "email_jobs_system" ON "email_jobs" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
CREATE POLICY "email_unsubscribes_tenant" ON "email_unsubscribes" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "email_unsubscribes_system" ON "email_unsubscribes" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
CREATE POLICY "service_invoice_sequences_system" ON "service_invoice_sequences" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
CREATE POLICY "service_invoice_sequences_platform" ON "service_invoice_sequences" AS PERMISSIVE FOR ALL TO "kaleva_platform" USING (true) WITH CHECK (true);