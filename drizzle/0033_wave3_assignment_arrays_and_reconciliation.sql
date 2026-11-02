-- Wave 3 (issue #88). The new columns come first, then every existing row is copied, and only then are the old tables dropped.
ALTER TABLE "staff_assignments" ADD COLUMN "branch_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "staff_assignments" ADD COLUMN "station_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
UPDATE "staff_assignments" a SET "branch_ids" = COALESCE((SELECT array_agg(b."branch_id" ORDER BY b."branch_id") FROM "staff_assignment_branches" b WHERE b."assignment_id" = a."id"), '{}'::uuid[]), "station_ids" = COALESCE((SELECT array_agg(s."station_id" ORDER BY s."station_id") FROM "staff_assignment_stations" s WHERE s."assignment_id" = a."id"), '{}'::uuid[]);--> statement-breakpoint
-- A counted-cash entry already saved on the Billing screen becomes an audit entry, which is where the screen now reads it from.
INSERT INTO "audit_logs" ("id", "occurred_at", "organization_id", "branch_id", "actor_type", "actor_id", "action", "entity_type", "entity_id", "after") SELECT r."id", COALESCE(r."closed_at", r."updated_at"), r."organization_id", r."branch_id", 'staff', r."closed_by_id"::text, 'billing.reconciliation_recorded', 'branch', r."branch_id"::text, jsonb_build_object('businessDate', r."business_date", 'countedCashPaise', r."counted_cash_paise", 'variancePaise', r."variance_paise", 'notes', r."notes") FROM "reconciliation_records" r WHERE r."counted_cash_paise" IS NOT NULL ON CONFLICT DO NOTHING;--> statement-breakpoint
DROP POLICY "staff_assignment_branches_tenant" ON "staff_assignment_branches" CASCADE;--> statement-breakpoint
DROP TABLE "staff_assignment_branches" CASCADE;--> statement-breakpoint
DROP POLICY "staff_assignment_stations_tenant" ON "staff_assignment_stations" CASCADE;--> statement-breakpoint
DROP TABLE "staff_assignment_stations" CASCADE;--> statement-breakpoint
DROP POLICY "reconciliation_records_branch" ON "reconciliation_records" CASCADE;--> statement-breakpoint
DROP POLICY "reconciliation_records_platform_read" ON "reconciliation_records" CASCADE;--> statement-breakpoint
DROP TABLE "reconciliation_records" CASCADE;