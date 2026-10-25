DROP INDEX "table_sessions_one_live_uq";--> statement-breakpoint
ALTER TABLE "table_sessions" ADD COLUMN "solo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "tables" ADD COLUMN "kind" text DEFAULT 'table' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "tables_branch_service_point_uq" ON "tables" USING btree ("branch_id","kind") WHERE "tables"."kind" <> 'table';--> statement-breakpoint
CREATE UNIQUE INDEX "table_sessions_one_live_uq" ON "table_sessions" USING btree ("table_id") WHERE "table_sessions"."status" <> 'closed' and not "table_sessions"."solo";--> statement-breakpoint
ALTER TABLE "tables" ADD CONSTRAINT "tables_kind_chk" CHECK ("tables"."kind" in ('table', 'walk_up', 'takeaway'));
--> statement-breakpoint
-- Cashiers can now place orders for guests. Restaurants that already have a Cashier access level get the permission too.
INSERT INTO "permission_set_items" ("permission_set_id", "permission", "organization_id")
SELECT "id", 'orders.create', "organization_id" FROM "permission_sets" WHERE "template_key" = 'cashier'
ON CONFLICT DO NOTHING;
