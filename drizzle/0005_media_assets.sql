CREATE TABLE "media_assets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"key" text NOT NULL,
	"url" text NOT NULL,
	"content_type" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"bytes" integer NOT NULL,
	"content_hash" text NOT NULL,
	"purpose" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_assets_id_org_uq" UNIQUE("id","organization_id"),
	CONSTRAINT "media_assets_purpose_chk" CHECK ("media_assets"."purpose" in ('menu', 'brand')),
	CONSTRAINT "media_assets_size_chk" CHECK ("media_assets"."bytes" between 1 and 5242880),
	CONSTRAINT "media_assets_dims_chk" CHECK ("media_assets"."width" > 0 and "media_assets"."height" > 0)
);
--> statement-breakpoint
ALTER TABLE "media_assets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "media_assets_org_hash_uq" ON "media_assets" USING btree ("organization_id","content_hash");--> statement-breakpoint
CREATE INDEX "media_assets_created_idx" ON "media_assets" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_image_fk" FOREIGN KEY ("image_asset_id","organization_id") REFERENCES "public"."media_assets"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_page_settings" ADD CONSTRAINT "public_page_logo_fk" FOREIGN KEY ("logo_media_id","organization_id") REFERENCES "public"."media_assets"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_page_settings" ADD CONSTRAINT "public_page_cover_fk" FOREIGN KEY ("cover_media_id","organization_id") REFERENCES "public"."media_assets"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "media_assets_tenant" ON "media_assets" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "media_assets_system" ON "media_assets" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
CREATE POLICY "media_assets_platform_read" ON "media_assets" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);