ALTER TABLE "bill_splits" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "api_keys" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "webhook_deliveries" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "webhook_endpoints" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "print_jobs" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "printers" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "billing_accounts" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "mandate_events" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "mandates" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY "bill_splits_branch" ON "bill_splits" CASCADE;--> statement-breakpoint
DROP POLICY "bill_splits_platform_read" ON "bill_splits" CASCADE;--> statement-breakpoint
DROP TABLE "bill_splits" CASCADE;--> statement-breakpoint
DROP POLICY "api_keys_tenant" ON "api_keys" CASCADE;--> statement-breakpoint
DROP POLICY "api_keys_system" ON "api_keys" CASCADE;--> statement-breakpoint
DROP POLICY "api_keys_platform_read" ON "api_keys" CASCADE;--> statement-breakpoint
DROP TABLE "api_keys" CASCADE;--> statement-breakpoint
DROP POLICY "webhook_deliveries_tenant" ON "webhook_deliveries" CASCADE;--> statement-breakpoint
DROP POLICY "webhook_deliveries_system" ON "webhook_deliveries" CASCADE;--> statement-breakpoint
DROP POLICY "webhook_deliveries_platform_read" ON "webhook_deliveries" CASCADE;--> statement-breakpoint
DROP TABLE "webhook_deliveries" CASCADE;--> statement-breakpoint
DROP POLICY "webhook_endpoints_tenant" ON "webhook_endpoints" CASCADE;--> statement-breakpoint
DROP POLICY "webhook_endpoints_system" ON "webhook_endpoints" CASCADE;--> statement-breakpoint
DROP POLICY "webhook_endpoints_platform_read" ON "webhook_endpoints" CASCADE;--> statement-breakpoint
DROP TABLE "webhook_endpoints" CASCADE;--> statement-breakpoint
DROP POLICY "print_jobs_branch" ON "print_jobs" CASCADE;--> statement-breakpoint
DROP POLICY "print_jobs_platform_read" ON "print_jobs" CASCADE;--> statement-breakpoint
DROP TABLE "print_jobs" CASCADE;--> statement-breakpoint
DROP POLICY "printers_branch" ON "printers" CASCADE;--> statement-breakpoint
DROP POLICY "printers_platform_read" ON "printers" CASCADE;--> statement-breakpoint
DROP TABLE "printers" CASCADE;--> statement-breakpoint
DROP POLICY "billing_accounts_tenant" ON "billing_accounts" CASCADE;--> statement-breakpoint
DROP POLICY "billing_accounts_system" ON "billing_accounts" CASCADE;--> statement-breakpoint
DROP POLICY "billing_accounts_platform" ON "billing_accounts" CASCADE;--> statement-breakpoint
DROP TABLE "billing_accounts" CASCADE;--> statement-breakpoint
DROP POLICY "mandate_events_tenant" ON "mandate_events" CASCADE;--> statement-breakpoint
DROP POLICY "mandate_events_system" ON "mandate_events" CASCADE;--> statement-breakpoint
DROP POLICY "mandate_events_platform" ON "mandate_events" CASCADE;--> statement-breakpoint
DROP TABLE "mandate_events" CASCADE;--> statement-breakpoint
DROP POLICY "mandates_tenant" ON "mandates" CASCADE;--> statement-breakpoint
DROP POLICY "mandates_system" ON "mandates" CASCADE;--> statement-breakpoint
DROP POLICY "mandates_platform" ON "mandates" CASCADE;--> statement-breakpoint
DROP TABLE "mandates" CASCADE;--> statement-breakpoint
ALTER TABLE "subscription_payments" DROP CONSTRAINT "subscription_payments_method_chk";--> statement-breakpoint
ALTER TABLE "subscription_payments" DROP CONSTRAINT IF EXISTS "subscription_payments_mandate_id_mandates_id_fk";
--> statement-breakpoint
ALTER TABLE "subscription_payments" DROP COLUMN "mandate_id";--> statement-breakpoint
-- AutoPay was never shipped; any payment recorded with it is kept as a normal UPI payment.
UPDATE "subscription_payments" SET "method" = 'upi' WHERE "method" = 'autopay';--> statement-breakpoint
ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_method_chk" CHECK ("subscription_payments"."method" in ('upi', 'manual'));