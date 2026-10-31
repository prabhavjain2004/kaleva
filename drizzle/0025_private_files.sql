CREATE TABLE "private_files" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"key" text NOT NULL,
	"content_type" text NOT NULL,
	"bytes" integer NOT NULL,
	"purpose" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "private_files_id_org_uq" UNIQUE("id","organization_id"),
	CONSTRAINT "private_files_purpose_chk" CHECK ("private_files"."purpose" in ('receipt')),
	CONSTRAINT "private_files_size_chk" CHECK ("private_files"."bytes" between 1 and 5242880)
);
--> statement-breakpoint
ALTER TABLE "private_files" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "export_jobs" ADD COLUMN "storage_key" text;--> statement-breakpoint
ALTER TABLE "private_files" ADD CONSTRAINT "private_files_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "private_files_key_uq" ON "private_files" USING btree ("key");--> statement-breakpoint
CREATE INDEX "private_files_created_idx" ON "private_files" USING btree ("created_at");--> statement-breakpoint
CREATE POLICY "private_files_tenant" ON "private_files" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "private_files_system" ON "private_files" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
CREATE POLICY "private_files_platform_read" ON "private_files" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);