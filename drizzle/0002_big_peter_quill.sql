CREATE TABLE "onboarding_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"step" text NOT NULL,
	"event" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "onboarding_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "onboarding_progress" (
	"organization_id" uuid PRIMARY KEY NOT NULL,
	"steps" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"current_step" text DEFAULT 'about' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "onboarding_progress" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "handles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"handle" text NOT NULL,
	"kind" text NOT NULL,
	"branch_id" uuid,
	"is_current" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "handles_kind_chk" CHECK ("handles"."kind" in ('organization', 'outlet')),
	CONSTRAINT "handles_branch_chk" CHECK (("handles"."kind" = 'outlet') = ("handles"."branch_id" is not null)),
	CONSTRAINT "handles_format_chk" CHECK ("handles"."handle" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length("handles"."handle") between 3 and 40)
);
--> statement-breakpoint
ALTER TABLE "handles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "public_page_settings" (
	"organization_id" uuid PRIMARY KEY NOT NULL,
	"published" boolean DEFAULT false NOT NULL,
	"tagline" text DEFAULT '' NOT NULL,
	"about" text DEFAULT '' NOT NULL,
	"cuisine" text[] DEFAULT '{}'::text[] NOT NULL,
	"logo_media_id" uuid,
	"cover_media_id" uuid,
	"theme_preset" text DEFAULT 'modern' NOT NULL,
	"accent" text DEFAULT 'teal' NOT NULL,
	"accent_custom" text,
	"social_links" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"show_contact" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "public_page_theme_chk" CHECK ("public_page_settings"."theme_preset" in ('classic', 'modern', 'street', 'minimal')),
	CONSTRAINT "public_page_custom_chk" CHECK ("public_page_settings"."accent_custom" is null or "public_page_settings"."accent_custom" ~ '^#[0-9a-f]{6}$')
);
--> statement-breakpoint
ALTER TABLE "public_page_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "stations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stations_id_org_uq" UNIQUE("id","organization_id"),
	CONSTRAINT "stations_key_chk" CHECK ("stations"."key" ~ '^[a-z][a-z0-9_]{0,23}$')
);
--> statement-breakpoint
ALTER TABLE "stations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "areas" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "areas_id_org_uq" UNIQUE("id","organization_id")
);
--> statement-breakpoint
ALTER TABLE "areas" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "qr_credentials" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"table_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"token_encrypted" text NOT NULL,
	"revoked_at" timestamp with time zone,
	"replaced_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "qr_credentials" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "tables" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"area_id" uuid,
	"label" text NOT NULL,
	"seats" integer DEFAULT 4 NOT NULL,
	"status" text DEFAULT 'enabled' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tables_id_org_uq" UNIQUE("id","organization_id"),
	CONSTRAINT "tables_status_chk" CHECK ("tables"."status" in ('enabled', 'disabled')),
	CONSTRAINT "tables_seats_chk" CHECK ("tables"."seats" between 1 and 100)
);
--> statement-breakpoint
ALTER TABLE "tables" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "service_charge_settings" (
	"branch_id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"rate_bp" integer DEFAULT 0 NOT NULL,
	"taxable" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_charge_rate_chk" CHECK ("service_charge_settings"."rate_bp" between 0 and 3000)
);
--> statement-breakpoint
ALTER TABLE "service_charge_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "tax_rates" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"rate_bp" integer NOT NULL,
	"valid_from" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tax_rates_rate_chk" CHECK ("tax_rates"."rate_bp" between 0 and 10000)
);
--> statement-breakpoint
ALTER TABLE "tax_rates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "branch_hours" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"weekday" integer NOT NULL,
	"opens_at" text NOT NULL,
	"closes_at" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "branch_hours_weekday_chk" CHECK ("branch_hours"."weekday" between 1 and 7),
	CONSTRAINT "branch_hours_opens_chk" CHECK ("branch_hours"."opens_at" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
	CONSTRAINT "branch_hours_closes_chk" CHECK ("branch_hours"."closes_at" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
);
--> statement-breakpoint
ALTER TABLE "branch_hours" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "branch_settings" (
	"branch_id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"order_confirmation_required" boolean DEFAULT true NOT NULL,
	"confirmation_timeout_minutes" integer DEFAULT 5 NOT NULL,
	"prices_include_tax" boolean DEFAULT false NOT NULL,
	"stale_session_alert_hours" integer DEFAULT 4 NOT NULL,
	"ordering_enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "branch_settings_timeout_chk" CHECK ("branch_settings"."confirmation_timeout_minutes" between 1 and 120),
	CONSTRAINT "branch_settings_stale_chk" CHECK ("branch_settings"."stale_session_alert_hours" between 1 and 48)
);
--> statement-breakpoint
ALTER TABLE "branch_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "venue_type" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "outlet_band" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "menu_sameness" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "prep_style" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "team_size" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "gst_registered" boolean;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "menu_start" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "legal_name" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "gstin" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "tax_decision_at" timestamp with time zone;--> statement-breakpoint
-- Moved ahead of the foreign keys that reference it (drizzle-kit emitted it afterwards).
ALTER TABLE "branches" ADD CONSTRAINT "branches_id_org_uq" UNIQUE("id","organization_id");--> statement-breakpoint
ALTER TABLE "onboarding_events" ADD CONSTRAINT "onboarding_events_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "onboarding_progress" ADD CONSTRAINT "onboarding_progress_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "handles" ADD CONSTRAINT "handles_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "handles" ADD CONSTRAINT "handles_branch_org_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public_page_settings" ADD CONSTRAINT "public_page_settings_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stations" ADD CONSTRAINT "stations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stations" ADD CONSTRAINT "stations_branch_org_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "areas" ADD CONSTRAINT "areas_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "areas" ADD CONSTRAINT "areas_branch_org_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_credentials" ADD CONSTRAINT "qr_credentials_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_credentials" ADD CONSTRAINT "qr_credentials_table_id_tables_id_fk" FOREIGN KEY ("table_id") REFERENCES "public"."tables"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_credentials" ADD CONSTRAINT "qr_credentials_branch_org_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tables" ADD CONSTRAINT "tables_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tables" ADD CONSTRAINT "tables_area_id_areas_id_fk" FOREIGN KEY ("area_id") REFERENCES "public"."areas"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tables" ADD CONSTRAINT "tables_branch_org_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_charge_settings" ADD CONSTRAINT "service_charge_settings_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_charge_settings" ADD CONSTRAINT "service_charge_branch_org_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_rates" ADD CONSTRAINT "tax_rates_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_hours" ADD CONSTRAINT "branch_hours_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_hours" ADD CONSTRAINT "branch_hours_branch_org_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_settings" ADD CONSTRAINT "branch_settings_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_settings" ADD CONSTRAINT "branch_settings_branch_org_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "onboarding_events_org_idx" ON "onboarding_events" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "handles_org_handle_uq" ON "handles" USING btree (lower("handle")) WHERE "handles"."kind" = 'organization';--> statement-breakpoint
CREATE UNIQUE INDEX "handles_outlet_handle_uq" ON "handles" USING btree ("organization_id",lower("handle")) WHERE "handles"."kind" = 'outlet';--> statement-breakpoint
CREATE UNIQUE INDEX "handles_one_current_org_uq" ON "handles" USING btree ("organization_id") WHERE "handles"."kind" = 'organization' and "handles"."is_current";--> statement-breakpoint
CREATE INDEX "handles_org_idx" ON "handles" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stations_branch_key_uq" ON "stations" USING btree ("branch_id","key");--> statement-breakpoint
CREATE UNIQUE INDEX "stations_one_default_uq" ON "stations" USING btree ("branch_id") WHERE "stations"."is_default";--> statement-breakpoint
CREATE INDEX "stations_org_idx" ON "stations" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "areas_branch_name_uq" ON "areas" USING btree ("branch_id",lower("name"));--> statement-breakpoint
CREATE INDEX "areas_org_idx" ON "areas" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "qr_credentials_hash_uq" ON "qr_credentials" USING btree ("token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "qr_credentials_one_live_uq" ON "qr_credentials" USING btree ("table_id") WHERE "qr_credentials"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "qr_credentials_org_idx" ON "qr_credentials" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tables_branch_label_uq" ON "tables" USING btree ("branch_id",lower("label"));--> statement-breakpoint
CREATE INDEX "tables_org_idx" ON "tables" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "tables_area_idx" ON "tables" USING btree ("area_id");--> statement-breakpoint
CREATE INDEX "service_charge_org_idx" ON "service_charge_settings" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "tax_rates_org_idx" ON "tax_rates" USING btree ("organization_id","name","valid_from");--> statement-breakpoint
CREATE INDEX "branch_hours_branch_idx" ON "branch_hours" USING btree ("branch_id","weekday");--> statement-breakpoint
CREATE INDEX "branch_settings_org_idx" ON "branch_settings" USING btree ("organization_id");--> statement-breakpoint
ALTER TABLE "staff_assignment_branches" ADD CONSTRAINT "staff_assignment_branches_branch_org_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_assignment_stations" ADD CONSTRAINT "staff_assignment_stations_station_org_fk" FOREIGN KEY ("station_id","organization_id") REFERENCES "public"."stations"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "onboarding_events_tenant" ON "onboarding_events" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "onboarding_events_platform_read" ON "onboarding_events" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "onboarding_progress_tenant" ON "onboarding_progress" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "onboarding_progress_platform_read" ON "onboarding_progress" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "handles_tenant" ON "handles" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "handles_public_resolve" ON "handles" AS PERMISSIVE FOR SELECT TO "kaleva_app" USING (true);--> statement-breakpoint
CREATE POLICY "handles_platform_read" ON "handles" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "public_page_settings_tenant" ON "public_page_settings" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "public_page_settings_platform_read" ON "public_page_settings" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "stations_branch" ON "stations" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end)) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end));--> statement-breakpoint
CREATE POLICY "stations_platform_read" ON "stations" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "areas_branch" ON "areas" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end)) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end));--> statement-breakpoint
CREATE POLICY "areas_platform_read" ON "areas" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "qr_credentials_branch" ON "qr_credentials" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end)) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end));--> statement-breakpoint
CREATE POLICY "qr_credentials_platform_read" ON "qr_credentials" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tables_branch" ON "tables" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end)) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end));--> statement-breakpoint
CREATE POLICY "tables_platform_read" ON "tables" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "service_charge_settings_tenant" ON "service_charge_settings" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "service_charge_settings_platform_read" ON "service_charge_settings" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tax_rates_tenant" ON "tax_rates" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tax_rates_platform_read" ON "tax_rates" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "branch_hours_tenant" ON "branch_hours" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "branch_hours_platform_read" ON "branch_hours" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "branch_settings_tenant" ON "branch_settings" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "branch_settings_platform_read" ON "branch_settings" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);