CREATE TABLE "item_modifier_groups" (
	"organization_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "item_modifier_groups_pk" UNIQUE("item_id","group_id")
);
--> statement-breakpoint
ALTER TABLE "item_modifier_groups" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "item_variants" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"name" text NOT NULL,
	"price_paise" bigint NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"available" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "item_variants_id_org_uq" UNIQUE("id","organization_id"),
	CONSTRAINT "item_variants_price_chk" CHECK ("item_variants"."price_paise" between 0 and 100000000),
	CONSTRAINT "item_variants_name_chk" CHECK (char_length(btrim("item_variants"."name")) between 1 and 60)
);
--> statement-breakpoint
ALTER TABLE "item_variants" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "menu_categories" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"parent_id" uuid,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "menu_categories_id_org_uq" UNIQUE("id","organization_id"),
	CONSTRAINT "menu_categories_status_chk" CHECK ("menu_categories"."status" in ('draft', 'published')),
	CONSTRAINT "menu_categories_name_chk" CHECK (char_length(btrim("menu_categories"."name")) between 1 and 80)
);
--> statement-breakpoint
ALTER TABLE "menu_categories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "menu_change_log" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid,
	"entity_name" text NOT NULL,
	"action" text NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"actor_id" uuid,
	"branch_id" uuid,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "menu_change_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "menu_items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"dietary_mark" text NOT NULL,
	"spice_level" smallint,
	"allergens" text,
	"prep_minutes" integer,
	"tax_rate_name" text NOT NULL,
	"station_key" text DEFAULT 'kitchen' NOT NULL,
	"image_asset_id" uuid,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"available" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "menu_items_id_org_uq" UNIQUE("id","organization_id"),
	CONSTRAINT "menu_items_status_chk" CHECK ("menu_items"."status" in ('draft', 'published')),
	CONSTRAINT "menu_items_mark_chk" CHECK ("menu_items"."dietary_mark" in ('veg', 'non_veg', 'egg')),
	CONSTRAINT "menu_items_spice_chk" CHECK ("menu_items"."spice_level" is null or "menu_items"."spice_level" between 0 and 3),
	CONSTRAINT "menu_items_prep_chk" CHECK ("menu_items"."prep_minutes" is null or "menu_items"."prep_minutes" between 0 and 600),
	CONSTRAINT "menu_items_name_chk" CHECK (char_length(btrim("menu_items"."name")) between 1 and 120),
	CONSTRAINT "menu_items_station_chk" CHECK ("menu_items"."station_key" ~ '^[a-z][a-z0-9_]{0,23}$')
);
--> statement-breakpoint
ALTER TABLE "menu_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "modifier_groups" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"min_select" integer DEFAULT 0 NOT NULL,
	"max_select" integer,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "modifier_groups_id_org_uq" UNIQUE("id","organization_id"),
	CONSTRAINT "modifier_groups_min_chk" CHECK ("modifier_groups"."min_select" between 0 and 50),
	CONSTRAINT "modifier_groups_max_chk" CHECK ("modifier_groups"."max_select" is null or ("modifier_groups"."max_select" between 1 and 50 and "modifier_groups"."max_select" >= "modifier_groups"."min_select")),
	CONSTRAINT "modifier_groups_name_chk" CHECK (char_length(btrim("modifier_groups"."name")) between 1 and 80)
);
--> statement-breakpoint
ALTER TABLE "modifier_groups" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "modifiers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"name" text NOT NULL,
	"price_delta_paise" bigint DEFAULT 0 NOT NULL,
	"available" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "modifiers_id_org_uq" UNIQUE("id","organization_id"),
	CONSTRAINT "modifiers_price_chk" CHECK ("modifiers"."price_delta_paise" between 0 and 100000000),
	CONSTRAINT "modifiers_name_chk" CHECK (char_length(btrim("modifiers"."name")) between 1 and 60)
);
--> statement-breakpoint
ALTER TABLE "modifiers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "item_modifier_groups" ADD CONSTRAINT "item_modifier_groups_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_modifier_groups" ADD CONSTRAINT "item_modifier_groups_item_fk" FOREIGN KEY ("item_id","organization_id") REFERENCES "public"."menu_items"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_modifier_groups" ADD CONSTRAINT "item_modifier_groups_group_fk" FOREIGN KEY ("group_id","organization_id") REFERENCES "public"."modifier_groups"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_variants" ADD CONSTRAINT "item_variants_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "item_variants" ADD CONSTRAINT "item_variants_item_fk" FOREIGN KEY ("item_id","organization_id") REFERENCES "public"."menu_items"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_categories" ADD CONSTRAINT "menu_categories_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_categories" ADD CONSTRAINT "menu_categories_parent_fk" FOREIGN KEY ("parent_id","organization_id") REFERENCES "public"."menu_categories"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_change_log" ADD CONSTRAINT "menu_change_log_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_category_fk" FOREIGN KEY ("category_id","organization_id") REFERENCES "public"."menu_categories"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "modifier_groups" ADD CONSTRAINT "modifier_groups_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "modifiers" ADD CONSTRAINT "modifiers_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "modifiers" ADD CONSTRAINT "modifiers_group_fk" FOREIGN KEY ("group_id","organization_id") REFERENCES "public"."modifier_groups"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "item_modifier_groups_group_idx" ON "item_modifier_groups" USING btree ("organization_id","group_id");--> statement-breakpoint
CREATE UNIQUE INDEX "item_variants_one_default_uq" ON "item_variants" USING btree ("item_id") WHERE "item_variants"."is_default";--> statement-breakpoint
CREATE INDEX "item_variants_item_idx" ON "item_variants" USING btree ("organization_id","item_id","sort_order");--> statement-breakpoint
CREATE INDEX "menu_categories_org_idx" ON "menu_categories" USING btree ("organization_id","parent_id","sort_order");--> statement-breakpoint
CREATE INDEX "menu_change_log_org_idx" ON "menu_change_log" USING btree ("organization_id","occurred_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "menu_change_log_entity_idx" ON "menu_change_log" USING btree ("organization_id","entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "menu_items_category_idx" ON "menu_items" USING btree ("organization_id","category_id","sort_order");--> statement-breakpoint
CREATE INDEX "modifier_groups_org_idx" ON "modifier_groups" USING btree ("organization_id","sort_order");--> statement-breakpoint
CREATE INDEX "modifiers_group_idx" ON "modifiers" USING btree ("organization_id","group_id","sort_order");--> statement-breakpoint
CREATE POLICY "item_modifier_groups_tenant" ON "item_modifier_groups" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "item_modifier_groups_platform_read" ON "item_modifier_groups" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "item_variants_tenant" ON "item_variants" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "item_variants_platform_read" ON "item_variants" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "menu_categories_tenant" ON "menu_categories" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "menu_categories_platform_read" ON "menu_categories" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "menu_change_log_read" ON "menu_change_log" AS PERMISSIVE FOR SELECT TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "menu_change_log_insert" ON "menu_change_log" AS PERMISSIVE FOR INSERT TO "kaleva_app" WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "menu_change_log_platform_read" ON "menu_change_log" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "menu_items_tenant" ON "menu_items" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "menu_items_platform_read" ON "menu_items" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "modifier_groups_tenant" ON "modifier_groups" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "modifier_groups_platform_read" ON "modifier_groups" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "modifiers_tenant" ON "modifiers" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "modifiers_platform_read" ON "modifiers" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);