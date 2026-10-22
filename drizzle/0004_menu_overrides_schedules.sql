CREATE TABLE "branch_item_overrides" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"variant_id" uuid,
	"price_paise" bigint,
	"available" boolean,
	"hidden" boolean,
	"sold_out_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "branch_item_overrides_shape_chk" CHECK (("branch_item_overrides"."variant_id" is not null or "branch_item_overrides"."price_paise" is null) and ("branch_item_overrides"."variant_id" is null or "branch_item_overrides"."hidden" is null)),
	CONSTRAINT "branch_item_overrides_price_chk" CHECK ("branch_item_overrides"."price_paise" is null or "branch_item_overrides"."price_paise" between 0 and 100000000)
);
--> statement-breakpoint
ALTER TABLE "branch_item_overrides" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "branch_menu_settings" (
	"branch_id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"reset_sold_out_daily" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "branch_menu_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "branch_modifier_overrides" (
	"organization_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"modifier_id" uuid NOT NULL,
	"available" boolean NOT NULL,
	"sold_out_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "branch_modifier_overrides_pk" PRIMARY KEY("branch_id","modifier_id")
);
--> statement-breakpoint
ALTER TABLE "branch_modifier_overrides" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "menu_schedules" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"category_id" uuid,
	"item_id" uuid,
	"days" smallint[] NOT NULL,
	"start_minute" integer NOT NULL,
	"end_minute" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "menu_schedules_target_chk" CHECK (("menu_schedules"."category_id" is not null)::int + ("menu_schedules"."item_id" is not null)::int = 1),
	CONSTRAINT "menu_schedules_days_chk" CHECK (cardinality("menu_schedules"."days") between 1 and 7 and "menu_schedules"."days" <@ array[1,2,3,4,5,6,7]::smallint[]),
	CONSTRAINT "menu_schedules_minutes_chk" CHECK ("menu_schedules"."start_minute" between 0 and 1439 and "menu_schedules"."end_minute" between 0 and 1439 and "menu_schedules"."start_minute" <> "menu_schedules"."end_minute")
);
--> statement-breakpoint
ALTER TABLE "menu_schedules" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "item_variants" ADD COLUMN "sold_out_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "menu_items" ADD COLUMN "sold_out_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "modifiers" ADD COLUMN "sold_out_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "branch_item_overrides" ADD CONSTRAINT "branch_item_overrides_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_item_overrides" ADD CONSTRAINT "branch_item_overrides_branch_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_item_overrides" ADD CONSTRAINT "branch_item_overrides_item_fk" FOREIGN KEY ("item_id","organization_id") REFERENCES "public"."menu_items"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_item_overrides" ADD CONSTRAINT "branch_item_overrides_variant_fk" FOREIGN KEY ("variant_id","organization_id") REFERENCES "public"."item_variants"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_menu_settings" ADD CONSTRAINT "branch_menu_settings_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_menu_settings" ADD CONSTRAINT "branch_menu_settings_branch_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_modifier_overrides" ADD CONSTRAINT "branch_modifier_overrides_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_modifier_overrides" ADD CONSTRAINT "branch_modifier_overrides_branch_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_modifier_overrides" ADD CONSTRAINT "branch_modifier_overrides_modifier_fk" FOREIGN KEY ("modifier_id","organization_id") REFERENCES "public"."modifiers"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_schedules" ADD CONSTRAINT "menu_schedules_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_schedules" ADD CONSTRAINT "menu_schedules_category_fk" FOREIGN KEY ("category_id","organization_id") REFERENCES "public"."menu_categories"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_schedules" ADD CONSTRAINT "menu_schedules_item_fk" FOREIGN KEY ("item_id","organization_id") REFERENCES "public"."menu_items"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "branch_item_overrides_item_uq" ON "branch_item_overrides" USING btree ("branch_id","item_id") WHERE "branch_item_overrides"."variant_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "branch_item_overrides_variant_uq" ON "branch_item_overrides" USING btree ("branch_id","variant_id") WHERE "branch_item_overrides"."variant_id" is not null;--> statement-breakpoint
CREATE INDEX "branch_item_overrides_item_idx" ON "branch_item_overrides" USING btree ("organization_id","item_id");--> statement-breakpoint
CREATE INDEX "menu_schedules_category_idx" ON "menu_schedules" USING btree ("organization_id","category_id");--> statement-breakpoint
CREATE INDEX "menu_schedules_item_idx" ON "menu_schedules" USING btree ("organization_id","item_id");--> statement-breakpoint
CREATE POLICY "branch_item_overrides_branch" ON "branch_item_overrides" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end)) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end));--> statement-breakpoint
CREATE POLICY "branch_item_overrides_platform_read" ON "branch_item_overrides" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "branch_menu_settings_branch" ON "branch_menu_settings" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end)) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end));--> statement-breakpoint
CREATE POLICY "branch_menu_settings_platform_read" ON "branch_menu_settings" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "branch_modifier_overrides_branch" ON "branch_modifier_overrides" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end)) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end));--> statement-breakpoint
CREATE POLICY "branch_modifier_overrides_platform_read" ON "branch_modifier_overrides" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "menu_schedules_tenant" ON "menu_schedules" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "menu_schedules_platform_read" ON "menu_schedules" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);