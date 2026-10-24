CREATE TABLE "branch_special_hours" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"date" text NOT NULL,
	"closed" boolean DEFAULT false NOT NULL,
	"opens_at" text,
	"closes_at" text,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "branch_special_hours_branch_date_uq" UNIQUE("branch_id","date"),
	CONSTRAINT "branch_special_hours_date_chk" CHECK ("branch_special_hours"."date" ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'),
	CONSTRAINT "branch_special_hours_times_chk" CHECK (("branch_special_hours"."closed" and "branch_special_hours"."opens_at" is null and "branch_special_hours"."closes_at" is null) or (not "branch_special_hours"."closed" and "branch_special_hours"."opens_at" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and "branch_special_hours"."closes_at" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' and "branch_special_hours"."opens_at" <> "branch_special_hours"."closes_at"))
);
--> statement-breakpoint
ALTER TABLE "branch_special_hours" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "branch_settings" ADD COLUMN "open_override" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "branch_settings" ADD COLUMN "open_override_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "branch_special_hours" ADD CONSTRAINT "branch_special_hours_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_special_hours" ADD CONSTRAINT "branch_special_hours_branch_org_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "branch_special_hours_org_idx" ON "branch_special_hours" USING btree ("organization_id");--> statement-breakpoint
CREATE POLICY "branch_special_hours_tenant" ON "branch_special_hours" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "branch_special_hours_platform_read" ON "branch_special_hours" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);