CREATE TABLE "dashboards" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"visibility" text DEFAULT 'private' NOT NULL,
	"owner_user_id" uuid NOT NULL,
	"widgets" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dashboards_visibility_chk" CHECK ("dashboards"."visibility" in ('shared', 'private')),
	CONSTRAINT "dashboards_name_chk" CHECK (char_length("dashboards"."name") between 1 and 60),
	CONSTRAINT "dashboards_widgets_chk" CHECK (jsonb_typeof("dashboards"."widgets") = 'array' and jsonb_array_length("dashboards"."widgets") <= 24)
);
--> statement-breakpoint
ALTER TABLE "dashboards" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "dashboards" ADD CONSTRAINT "dashboards_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dashboards_org_idx" ON "dashboards" USING btree ("organization_id","visibility");--> statement-breakpoint
CREATE POLICY "dashboards_tenant" ON "dashboards" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (visibility = 'shared' or owner_user_id = nullif(current_setting('app.user_id', true), '')::uuid)) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (visibility = 'shared' or owner_user_id = nullif(current_setting('app.user_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "dashboards_platform_read" ON "dashboards" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);