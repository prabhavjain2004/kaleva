CREATE TABLE "table_waiter_assignments" (
	"table_id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "table_waiter_assignments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "table_waiter_assignments" ADD CONSTRAINT "table_waiter_assignments_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "table_waiter_assignments" ADD CONSTRAINT "table_waiter_assignments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "table_waiter_assignments" ADD CONSTRAINT "table_waiter_assignments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "table_waiter_assignments" ADD CONSTRAINT "table_waiter_assignments_table_org_fk" FOREIGN KEY ("table_id","organization_id") REFERENCES "public"."tables"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "table_waiter_assignments" ADD CONSTRAINT "table_waiter_assignments_branch_org_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "table_waiter_assignments_user_idx" ON "table_waiter_assignments" USING btree ("user_id","branch_id");--> statement-breakpoint
CREATE INDEX "table_waiter_assignments_branch_idx" ON "table_waiter_assignments" USING btree ("branch_id");--> statement-breakpoint
CREATE POLICY "table_waiter_assignments_branch" ON "table_waiter_assignments" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end)) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end));--> statement-breakpoint
CREATE POLICY "table_waiter_assignments_platform_read" ON "table_waiter_assignments" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);