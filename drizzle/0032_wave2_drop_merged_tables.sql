DROP POLICY "permission_set_items_tenant" ON "permission_set_items" CASCADE;--> statement-breakpoint
DROP POLICY "permission_set_items_platform_read" ON "permission_set_items" CASCADE;--> statement-breakpoint
DROP TABLE "permission_set_items" CASCADE;--> statement-breakpoint
DROP POLICY "invoice_sequences_branch" ON "invoice_sequences" CASCADE;--> statement-breakpoint
DROP POLICY "invoice_sequences_platform_read" ON "invoice_sequences" CASCADE;--> statement-breakpoint
DROP TABLE "invoice_sequences" CASCADE;--> statement-breakpoint
DROP POLICY "back_office_settings_tenant" ON "back_office_settings" CASCADE;--> statement-breakpoint
DROP POLICY "back_office_settings_platform_read" ON "back_office_settings" CASCADE;--> statement-breakpoint
DROP TABLE "back_office_settings" CASCADE;--> statement-breakpoint
DROP POLICY "branch_menu_settings_branch" ON "branch_menu_settings" CASCADE;--> statement-breakpoint
DROP POLICY "branch_menu_settings_platform_read" ON "branch_menu_settings" CASCADE;--> statement-breakpoint
DROP TABLE "branch_menu_settings" CASCADE;--> statement-breakpoint
DROP POLICY "menu_change_log_read" ON "menu_change_log" CASCADE;--> statement-breakpoint
DROP POLICY "menu_change_log_insert" ON "menu_change_log" CASCADE;--> statement-breakpoint
DROP POLICY "menu_change_log_platform_read" ON "menu_change_log" CASCADE;--> statement-breakpoint
DROP TABLE "menu_change_log" CASCADE;--> statement-breakpoint
DROP POLICY "onboarding_events_tenant" ON "onboarding_events" CASCADE;--> statement-breakpoint
DROP POLICY "onboarding_events_platform_read" ON "onboarding_events" CASCADE;--> statement-breakpoint
DROP TABLE "onboarding_events" CASCADE;--> statement-breakpoint
DROP POLICY "onboarding_progress_tenant" ON "onboarding_progress" CASCADE;--> statement-breakpoint
DROP POLICY "onboarding_progress_platform_read" ON "onboarding_progress" CASCADE;--> statement-breakpoint
DROP TABLE "onboarding_progress" CASCADE;--> statement-breakpoint
DROP POLICY "branch_counters_branch" ON "branch_counters" CASCADE;--> statement-breakpoint
DROP TABLE "branch_counters" CASCADE;--> statement-breakpoint
DROP POLICY "order_revisions_branch" ON "order_revisions" CASCADE;--> statement-breakpoint
DROP POLICY "order_revisions_platform_read" ON "order_revisions" CASCADE;--> statement-breakpoint
DROP TABLE "order_revisions" CASCADE;--> statement-breakpoint
DROP POLICY "purchase_order_counters_tenant" ON "purchase_order_counters" CASCADE;--> statement-breakpoint
DROP POLICY "purchase_order_counters_platform_read" ON "purchase_order_counters" CASCADE;--> statement-breakpoint
DROP TABLE "purchase_order_counters" CASCADE;--> statement-breakpoint
DROP POLICY "billing_notices_tenant" ON "billing_notices" CASCADE;--> statement-breakpoint
DROP POLICY "billing_notices_system" ON "billing_notices" CASCADE;--> statement-breakpoint
DROP POLICY "billing_notices_platform" ON "billing_notices" CASCADE;--> statement-breakpoint
DROP TABLE "billing_notices" CASCADE;--> statement-breakpoint
DROP POLICY "entitlement_events_tenant" ON "entitlement_events" CASCADE;--> statement-breakpoint
DROP POLICY "entitlement_events_system" ON "entitlement_events" CASCADE;--> statement-breakpoint
DROP POLICY "entitlement_events_platform" ON "entitlement_events" CASCADE;--> statement-breakpoint
DROP TABLE "entitlement_events" CASCADE;--> statement-breakpoint
DROP POLICY "service_invoice_sequences_system" ON "service_invoice_sequences" CASCADE;--> statement-breakpoint
DROP POLICY "service_invoice_sequences_platform" ON "service_invoice_sequences" CASCADE;--> statement-breakpoint
DROP TABLE "service_invoice_sequences" CASCADE;--> statement-breakpoint
DROP POLICY "subscription_payment_lines_tenant" ON "subscription_payment_lines" CASCADE;--> statement-breakpoint
DROP POLICY "subscription_payment_lines_system" ON "subscription_payment_lines" CASCADE;--> statement-breakpoint
DROP POLICY "subscription_payment_lines_platform" ON "subscription_payment_lines" CASCADE;--> statement-breakpoint
DROP TABLE "subscription_payment_lines" CASCADE;--> statement-breakpoint
DROP POLICY "service_charge_settings_tenant" ON "service_charge_settings" CASCADE;--> statement-breakpoint
DROP POLICY "service_charge_settings_platform_read" ON "service_charge_settings" CASCADE;--> statement-breakpoint
DROP TABLE "service_charge_settings" CASCADE;--> statement-breakpoint
DROP POLICY "branch_hours_tenant" ON "branch_hours" CASCADE;--> statement-breakpoint
DROP POLICY "branch_hours_platform_read" ON "branch_hours" CASCADE;--> statement-breakpoint
DROP TABLE "branch_hours" CASCADE;--> statement-breakpoint
DROP POLICY "branch_special_hours_tenant" ON "branch_special_hours" CASCADE;--> statement-breakpoint
DROP POLICY "branch_special_hours_platform_read" ON "branch_special_hours" CASCADE;--> statement-breakpoint
DROP TABLE "branch_special_hours" CASCADE;--> statement-breakpoint
DROP POLICY "menu_category_translations_tenant" ON "menu_category_translations" CASCADE;--> statement-breakpoint
DROP POLICY "menu_category_translations_platform_read" ON "menu_category_translations" CASCADE;--> statement-breakpoint
DROP TABLE "menu_category_translations" CASCADE;--> statement-breakpoint
DROP POLICY "menu_item_translations_tenant" ON "menu_item_translations" CASCADE;--> statement-breakpoint
DROP POLICY "menu_item_translations_platform_read" ON "menu_item_translations" CASCADE;--> statement-breakpoint
DROP TABLE "menu_item_translations" CASCADE;