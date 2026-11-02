CREATE TABLE "customer_account_links" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"customer_user_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"bill_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "customer_account_links" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "customer_account_links" ADD CONSTRAINT "customer_account_links_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_account_links" ADD CONSTRAINT "customer_account_links_customer_user_id_customer_users_id_fk" FOREIGN KEY ("customer_user_id") REFERENCES "public"."customer_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_account_links" ADD CONSTRAINT "customer_account_links_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_account_links" ADD CONSTRAINT "customer_account_links_customer_org_fk" FOREIGN KEY ("customer_id","organization_id") REFERENCES "public"."org_customers"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "customer_account_links_org_user_uq" ON "customer_account_links" USING btree ("organization_id","customer_user_id");--> statement-breakpoint
CREATE INDEX "customer_account_links_customer_idx" ON "customer_account_links" USING btree ("customer_id");--> statement-breakpoint
CREATE POLICY "customer_account_links_tenant" ON "customer_account_links" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "customer_account_links_platform_read" ON "customer_account_links" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);