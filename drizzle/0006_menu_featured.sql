CREATE TABLE "featured_items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"branch_id" uuid,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "featured_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "featured_items" ADD CONSTRAINT "featured_items_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "featured_items" ADD CONSTRAINT "featured_items_item_fk" FOREIGN KEY ("item_id","organization_id") REFERENCES "public"."menu_items"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "featured_items" ADD CONSTRAINT "featured_items_branch_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "featured_items_org_item_uq" ON "featured_items" USING btree ("organization_id","item_id") WHERE "featured_items"."branch_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "featured_items_branch_item_uq" ON "featured_items" USING btree ("branch_id","item_id") WHERE "featured_items"."branch_id" is not null;--> statement-breakpoint
CREATE INDEX "featured_items_org_idx" ON "featured_items" USING btree ("organization_id","branch_id","sort_order");--> statement-breakpoint
CREATE POLICY "featured_items_tenant" ON "featured_items" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "featured_items_platform_read" ON "featured_items" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);