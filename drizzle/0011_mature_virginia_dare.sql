CREATE TABLE "daily_closes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	"status" text DEFAULT 'closed' NOT NULL,
	"total_bills_count" integer DEFAULT 0 NOT NULL,
	"total_billed_paise" bigint DEFAULT 0 NOT NULL,
	"gross_sales_paise" bigint DEFAULT 0 NOT NULL,
	"discounts_paise" bigint DEFAULT 0 NOT NULL,
	"net_sales_paise" bigint DEFAULT 0 NOT NULL,
	"taxes_paise" bigint DEFAULT 0 NOT NULL,
	"service_charge_paise" bigint DEFAULT 0 NOT NULL,
	"round_off_paise" bigint DEFAULT 0 NOT NULL,
	"expected_cash_paise" bigint DEFAULT 0 NOT NULL,
	"counted_cash_paise" bigint DEFAULT 0 NOT NULL,
	"variance_paise" bigint DEFAULT 0 NOT NULL,
	"by_method" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"open_sessions_count" integer DEFAULT 0 NOT NULL,
	"unsettled_paise" bigint DEFAULT 0 NOT NULL,
	"notes" text,
	"closed_by_id" uuid NOT NULL,
	"closed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reopened_by_id" uuid,
	"reopened_at" timestamp with time zone,
	"reopen_reason" text,
	"is_test" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "daily_closes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "daily_closes" ADD CONSTRAINT "daily_closes_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_closes" ADD CONSTRAINT "daily_closes_branch_org_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "daily_closes_branch_date_uniq" ON "daily_closes" USING btree ("branch_id","business_date") WHERE "daily_closes"."is_test" = false;--> statement-breakpoint
CREATE INDEX "daily_closes_org_date_idx" ON "daily_closes" USING btree ("organization_id","business_date");--> statement-breakpoint
CREATE POLICY "daily_closes_branch" ON "daily_closes" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end)) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end));--> statement-breakpoint
CREATE POLICY "daily_closes_platform_read" ON "daily_closes" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);