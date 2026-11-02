CREATE TABLE "ticket_flags" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"ticket_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"ticket_item_id" uuid,
	"reason" text NOT NULL,
	"new_estimate_minutes" integer,
	"sold_out_set" boolean DEFAULT false NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"resolved_by" uuid,
	CONSTRAINT "ticket_flags_kind_chk" CHECK ("ticket_flags"."kind" in ('delay', 'cannot_make')),
	CONSTRAINT "ticket_flags_estimate_chk" CHECK ("ticket_flags"."new_estimate_minutes" is null or "ticket_flags"."new_estimate_minutes" between 1 and 600)
);
--> statement-breakpoint
ALTER TABLE "ticket_flags" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "preparation_tickets" ADD COLUMN "recalled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "preparation_tickets" ADD COLUMN "recall_reason" text;--> statement-breakpoint
ALTER TABLE "ticket_flags" ADD CONSTRAINT "ticket_flags_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_flags" ADD CONSTRAINT "ticket_flags_ticket_org_fk" FOREIGN KEY ("ticket_id","organization_id") REFERENCES "public"."preparation_tickets"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_flags" ADD CONSTRAINT "ticket_flags_branch_org_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ticket_flags_ticket_idx" ON "ticket_flags" USING btree ("ticket_id","created_at");--> statement-breakpoint
CREATE INDEX "ticket_flags_branch_open_idx" ON "ticket_flags" USING btree ("branch_id","kind") WHERE "ticket_flags"."resolved_at" is null;--> statement-breakpoint
CREATE POLICY "ticket_flags_branch" ON "ticket_flags" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end)) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end));--> statement-breakpoint
CREATE POLICY "ticket_flags_platform_read" ON "ticket_flags" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);