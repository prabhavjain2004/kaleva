CREATE TABLE "coupon_redemptions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"coupon_id" uuid NOT NULL,
	"bill_id" uuid NOT NULL,
	"discount_paise" bigint NOT NULL,
	"redeemed_by_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "coupon_redemptions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "coupons" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"code" text NOT NULL,
	"description" text,
	"type" text NOT NULL,
	"value" integer NOT NULL,
	"min_bill_paise" bigint DEFAULT 0 NOT NULL,
	"valid_from" date,
	"valid_to" date,
	"max_uses" integer,
	"used_count" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "coupons_id_org_uq" UNIQUE("id","organization_id"),
	CONSTRAINT "coupons_type_chk" CHECK ("coupons"."type" in ('percent', 'amount')),
	CONSTRAINT "coupons_value_chk" CHECK ("coupons"."value" > 0 and ("coupons"."type" <> 'percent' or "coupons"."value" <= 10000)),
	CONSTRAINT "coupons_uses_chk" CHECK ("coupons"."used_count" >= 0 and ("coupons"."max_uses" is null or "coupons"."used_count" <= "coupons"."max_uses"))
);
--> statement-breakpoint
ALTER TABLE "coupons" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "customer_bill_links" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"bill_id" uuid NOT NULL,
	"spend_paise" bigint NOT NULL,
	"points_awarded" integer DEFAULT 0 NOT NULL,
	"linked_by_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "customer_bill_links" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "guest_feedback" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"bill_id" uuid NOT NULL,
	"rating" smallint NOT NULL,
	"comment" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guest_feedback_rating_chk" CHECK ("guest_feedback"."rating" between 1 and 5)
);
--> statement-breakpoint
ALTER TABLE "guest_feedback" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "loyalty_rules" (
	"organization_id" uuid PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"points_per_block" integer DEFAULT 1 NOT NULL,
	"block_paise" bigint DEFAULT 10000 NOT NULL,
	"point_value_paise" bigint DEFAULT 100 NOT NULL,
	"min_redeem_points" integer DEFAULT 10 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loyalty_rules_positive_chk" CHECK ("loyalty_rules"."points_per_block" > 0 and "loyalty_rules"."block_paise" > 0 and "loyalty_rules"."point_value_paise" > 0 and "loyalty_rules"."min_redeem_points" > 0)
);
--> statement-breakpoint
ALTER TABLE "loyalty_rules" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "api_keys" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"prefix" text NOT NULL,
	"key_hash" text NOT NULL,
	"scopes" text[] NOT NULL,
	"branch_id" uuid,
	"created_by_id" uuid NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "api_keys" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "webhook_deliveries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"endpoint_id" uuid NOT NULL,
	"event_type" text NOT NULL,
	"event_id" text NOT NULL,
	"body" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"response_status" integer,
	"last_error" text,
	"delivered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "webhook_deliveries_status_chk" CHECK ("webhook_deliveries"."status" in ('queued', 'delivered', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "webhook_deliveries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "webhook_endpoints" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"url" text NOT NULL,
	"secret_encrypted" text NOT NULL,
	"events" text[] NOT NULL,
	"description" text,
	"active" boolean DEFAULT true NOT NULL,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"created_by_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "webhook_endpoints_id_org_uq" UNIQUE("id","organization_id"),
	CONSTRAINT "webhook_endpoints_url_chk" CHECK ("webhook_endpoints"."url" ~ '^https://')
);
--> statement-breakpoint
ALTER TABLE "webhook_endpoints" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "back_office_settings" (
	"organization_id" uuid PRIMARY KEY NOT NULL,
	"allow_negative_stock" boolean DEFAULT false NOT NULL,
	"purchase_approval_above_paise" bigint,
	"expense_approval_above_paise" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "back_office_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "print_jobs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"printer_id" uuid,
	"kind" text NOT NULL,
	"subject_id" text,
	"status" text DEFAULT 'queued' NOT NULL,
	"document" jsonb NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"printed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "print_jobs_subject_uq" UNIQUE("printer_id","kind","subject_id"),
	CONSTRAINT "print_jobs_kind_chk" CHECK ("print_jobs"."kind" in ('ticket', 'receipt', 'test')),
	CONSTRAINT "print_jobs_status_chk" CHECK ("print_jobs"."status" in ('queued', 'printed', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "print_jobs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "printers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"station_id" uuid,
	"paper_width_mm" integer DEFAULT 80 NOT NULL,
	"auto_print_tickets" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "printers_id_org_uq" UNIQUE("id","organization_id"),
	CONSTRAINT "printers_kind_chk" CHECK ("printers"."kind" in ('browser', 'bridge')),
	CONSTRAINT "printers_width_chk" CHECK ("printers"."paper_width_mm" in (58, 80))
);
--> statement-breakpoint
ALTER TABLE "printers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "purchase_order_counters" (
	"organization_id" uuid PRIMARY KEY NOT NULL,
	"last_number" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "purchase_order_counters" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "purchase_order_lines" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"purchase_order_id" uuid NOT NULL,
	"ingredient_id" uuid NOT NULL,
	"quantity_ordered" numeric(14, 3) NOT NULL,
	"unit_cost_paise" bigint NOT NULL,
	"quantity_received" numeric(14, 3) DEFAULT '0' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "po_lines_qty_chk" CHECK ("purchase_order_lines"."quantity_ordered" > 0 and "purchase_order_lines"."quantity_received" >= 0),
	CONSTRAINT "po_lines_cost_chk" CHECK ("purchase_order_lines"."unit_cost_paise" >= 0)
);
--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "purchase_orders" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"po_number" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"expected_on" date,
	"notes" text,
	"total_paise" bigint DEFAULT 0 NOT NULL,
	"created_by_id" uuid NOT NULL,
	"sent_at" timestamp with time zone,
	"received_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "purchase_orders_id_org_uq" UNIQUE("id","organization_id"),
	CONSTRAINT "purchase_orders_status_chk" CHECK ("purchase_orders"."status" in ('draft', 'sent', 'partially_received', 'received', 'cancelled'))
);
--> statement-breakpoint
ALTER TABLE "purchase_orders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "supplier_invoices" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"purchase_order_id" uuid,
	"supplier_id" uuid NOT NULL,
	"invoice_number" text NOT NULL,
	"invoice_date" date NOT NULL,
	"due_date" date,
	"amount_paise" bigint NOT NULL,
	"status" text DEFAULT 'unpaid' NOT NULL,
	"paid_at" timestamp with time zone,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supplier_invoices_status_chk" CHECK ("supplier_invoices"."status" in ('unpaid', 'paid')),
	CONSTRAINT "supplier_invoices_amount_chk" CHECK ("supplier_invoices"."amount_paise" > 0)
);
--> statement-breakpoint
ALTER TABLE "supplier_invoices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "suppliers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"contact_name" text,
	"phone" text,
	"email" text,
	"gstin" text,
	"notes" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "suppliers_id_org_uq" UNIQUE("id","organization_id")
);
--> statement-breakpoint
ALTER TABLE "suppliers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "menu_category_translations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "menu_category_translations_locale_chk" CHECK ("menu_category_translations"."locale" in ('hi')),
	CONSTRAINT "menu_category_translations_name_chk" CHECK (char_length(btrim("menu_category_translations"."name")) between 1 and 80)
);
--> statement-breakpoint
ALTER TABLE "menu_category_translations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "menu_item_translations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "menu_item_translations_locale_chk" CHECK ("menu_item_translations"."locale" in ('hi')),
	CONSTRAINT "menu_item_translations_name_chk" CHECK (char_length(btrim("menu_item_translations"."name")) between 1 and 120)
);
--> statement-breakpoint
ALTER TABLE "menu_item_translations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "customer_consents" DROP CONSTRAINT "customer_consents_customer_id_org_customers_id_fk";
--> statement-breakpoint
ALTER TABLE "loyalty_ledgers" DROP CONSTRAINT "loyalty_ledgers_customer_id_org_customers_id_fk";
--> statement-breakpoint
ALTER TABLE "expense_entries" DROP CONSTRAINT "expense_entries_branch_id_branches_id_fk";
--> statement-breakpoint
ALTER TABLE "stock_locations" DROP CONSTRAINT "stock_locations_branch_id_branches_id_fk";
--> statement-breakpoint
ALTER TABLE "stock_movements" DROP CONSTRAINT "stock_movements_branch_id_branches_id_fk";
--> statement-breakpoint
DROP INDEX "customer_consents_customer_idx";--> statement-breakpoint
DROP INDEX "expense_categories_org_name_uq";--> statement-breakpoint
DROP INDEX "ingredients_org_name_uq";--> statement-breakpoint
ALTER TABLE "customer_consents" ALTER COLUMN "granted" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "customer_consents" ALTER COLUMN "source" SET DEFAULT 'staff_entry';--> statement-breakpoint
ALTER TABLE "expense_entries" ALTER COLUMN "expense_date" SET DATA TYPE date USING "expense_date"::date;--> statement-breakpoint
ALTER TABLE "ingredients" ALTER COLUMN "min_stock_threshold" SET DATA TYPE numeric(14, 3);--> statement-breakpoint
ALTER TABLE "ingredients" ALTER COLUMN "min_stock_threshold" SET DEFAULT '0';--> statement-breakpoint
ALTER TABLE "ingredients" ALTER COLUMN "min_stock_threshold" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "ingredients" ALTER COLUMN "cost_paise_per_unit" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "recipes" ALTER COLUMN "quantity_required" SET DATA TYPE numeric(14, 3);--> statement-breakpoint
ALTER TABLE "stock_movements" ALTER COLUMN "quantity_change" SET DATA TYPE numeric(14, 3);--> statement-breakpoint
ALTER TABLE "customer_consents" ADD COLUMN "recorded_by_id" uuid;--> statement-breakpoint
ALTER TABLE "loyalty_ledgers" ADD COLUMN "created_by_id" uuid;--> statement-breakpoint
ALTER TABLE "org_customers" ADD COLUMN "phone_last4" text;--> statement-breakpoint
ALTER TABLE "org_customers" ADD COLUMN "phone_verified" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "org_customers" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "expense_entries" ADD COLUMN "due_date" date;--> statement-breakpoint
ALTER TABLE "expense_entries" ADD COLUMN "receipt_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "expense_entries" ADD COLUMN "approval_status" text DEFAULT 'not_required' NOT NULL;--> statement-breakpoint
ALTER TABLE "expense_entries" ADD COLUMN "created_by_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "expense_entries" ADD COLUMN "decided_by_id" uuid;--> statement-breakpoint
ALTER TABLE "expense_entries" ADD COLUMN "decided_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "expense_entries" ADD COLUMN "decision_note" text;--> statement-breakpoint
ALTER TABLE "recipes" ADD COLUMN "modifier_id" uuid;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "unit_cost_paise" bigint;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "created_by_id" uuid;--> statement-breakpoint
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_coupon_org_fk" FOREIGN KEY ("coupon_id","organization_id") REFERENCES "public"."coupons"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_branch_org_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_bill_links" ADD CONSTRAINT "customer_bill_links_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_bill_links" ADD CONSTRAINT "customer_bill_links_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_customers" ADD CONSTRAINT "org_customers_id_org_uq" UNIQUE("id","organization_id");--> statement-breakpoint
ALTER TABLE "customer_bill_links" ADD CONSTRAINT "customer_bill_links_customer_org_fk" FOREIGN KEY ("customer_id","organization_id") REFERENCES "public"."org_customers"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_bill_links" ADD CONSTRAINT "customer_bill_links_branch_org_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guest_feedback" ADD CONSTRAINT "guest_feedback_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guest_feedback" ADD CONSTRAINT "guest_feedback_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guest_feedback" ADD CONSTRAINT "guest_feedback_branch_org_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_rules" ADD CONSTRAINT "loyalty_rules_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_endpoints" ADD CONSTRAINT "webhook_endpoints_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "back_office_settings" ADD CONSTRAINT "back_office_settings_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_jobs" ADD CONSTRAINT "print_jobs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_jobs" ADD CONSTRAINT "print_jobs_branch_org_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "print_jobs" ADD CONSTRAINT "print_jobs_printer_org_fk" FOREIGN KEY ("printer_id","organization_id") REFERENCES "public"."printers"("id","organization_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "printers" ADD CONSTRAINT "printers_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "printers" ADD CONSTRAINT "printers_branch_org_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_counters" ADD CONSTRAINT "purchase_order_counters_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_ingredient_id_ingredients_id_fk" FOREIGN KEY ("ingredient_id") REFERENCES "public"."ingredients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "po_lines_po_org_fk" FOREIGN KEY ("purchase_order_id","organization_id") REFERENCES "public"."purchase_orders"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "po_lines_branch_org_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_branch_org_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_supplier_org_fk" FOREIGN KEY ("supplier_id","organization_id") REFERENCES "public"."suppliers"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_invoices" ADD CONSTRAINT "supplier_invoices_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_invoices" ADD CONSTRAINT "supplier_invoices_branch_org_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_invoices" ADD CONSTRAINT "supplier_invoices_supplier_org_fk" FOREIGN KEY ("supplier_id","organization_id") REFERENCES "public"."suppliers"("id","organization_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_invoices" ADD CONSTRAINT "supplier_invoices_po_org_fk" FOREIGN KEY ("purchase_order_id","organization_id") REFERENCES "public"."purchase_orders"("id","organization_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_category_translations" ADD CONSTRAINT "menu_category_translations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_category_translations" ADD CONSTRAINT "menu_category_translations_cat_org_fk" FOREIGN KEY ("category_id","organization_id") REFERENCES "public"."menu_categories"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_item_translations" ADD CONSTRAINT "menu_item_translations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_item_translations" ADD CONSTRAINT "menu_item_translations_item_org_fk" FOREIGN KEY ("item_id","organization_id") REFERENCES "public"."menu_items"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "coupon_redemptions_bill_uq" ON "coupon_redemptions" USING btree ("bill_id");--> statement-breakpoint
CREATE UNIQUE INDEX "coupons_org_code_uq" ON "coupons" USING btree ("organization_id",upper("code"));--> statement-breakpoint
CREATE UNIQUE INDEX "customer_bill_links_bill_uq" ON "customer_bill_links" USING btree ("bill_id");--> statement-breakpoint
CREATE INDEX "customer_bill_links_customer_idx" ON "customer_bill_links" USING btree ("customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "guest_feedback_bill_uq" ON "guest_feedback" USING btree ("bill_id");--> statement-breakpoint
CREATE INDEX "guest_feedback_branch_idx" ON "guest_feedback" USING btree ("branch_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "api_keys_hash_uq" ON "api_keys" USING btree ("key_hash");--> statement-breakpoint
CREATE INDEX "api_keys_org_idx" ON "api_keys" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "webhook_deliveries_once_uq" ON "webhook_deliveries" USING btree ("endpoint_id","event_id");--> statement-breakpoint
CREATE INDEX "webhook_deliveries_due_idx" ON "webhook_deliveries" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "webhook_endpoints_org_idx" ON "webhook_endpoints" USING btree ("organization_id","active");--> statement-breakpoint
CREATE INDEX "print_jobs_queue_idx" ON "print_jobs" USING btree ("branch_id","status","created_at");--> statement-breakpoint
CREATE INDEX "printers_branch_idx" ON "printers" USING btree ("branch_id");--> statement-breakpoint
CREATE INDEX "po_lines_po_idx" ON "purchase_order_lines" USING btree ("purchase_order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "po_lines_ingredient_uq" ON "purchase_order_lines" USING btree ("purchase_order_id","ingredient_id");--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_orders_number_uq" ON "purchase_orders" USING btree ("organization_id","po_number");--> statement-breakpoint
CREATE INDEX "purchase_orders_branch_status_idx" ON "purchase_orders" USING btree ("branch_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_invoices_number_uq" ON "supplier_invoices" USING btree ("organization_id","supplier_id","invoice_number");--> statement-breakpoint
CREATE INDEX "supplier_invoices_due_idx" ON "supplier_invoices" USING btree ("organization_id","status","due_date");--> statement-breakpoint
CREATE UNIQUE INDEX "suppliers_org_name_uq" ON "suppliers" USING btree ("organization_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "menu_category_translations_uq" ON "menu_category_translations" USING btree ("category_id","locale");--> statement-breakpoint
CREATE UNIQUE INDEX "menu_item_translations_uq" ON "menu_item_translations" USING btree ("item_id","locale");--> statement-breakpoint
ALTER TABLE "customer_consents" ADD CONSTRAINT "customer_consents_customer_org_fk" FOREIGN KEY ("customer_id","organization_id") REFERENCES "public"."org_customers"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_ledgers" ADD CONSTRAINT "loyalty_ledgers_customer_org_fk" FOREIGN KEY ("customer_id","organization_id") REFERENCES "public"."org_customers"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_entries" ADD CONSTRAINT "expense_entries_branch_org_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_item_org_fk" FOREIGN KEY ("menu_item_id","organization_id") REFERENCES "public"."menu_items"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_locations" ADD CONSTRAINT "stock_locations_branch_org_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_branch_org_fk" FOREIGN KEY ("branch_id","organization_id") REFERENCES "public"."branches"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "loyalty_ledgers_bill_once_uq" ON "loyalty_ledgers" USING btree ("customer_id","reference_type","reference_id","reason") WHERE "loyalty_ledgers"."reason" = 'order_earned';--> statement-breakpoint
CREATE INDEX "expense_entries_due_idx" ON "expense_entries" USING btree ("organization_id","payment_status","due_date");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_locations_one_default_uq" ON "stock_locations" USING btree ("branch_id") WHERE "stock_locations"."is_default";--> statement-breakpoint
CREATE UNIQUE INDEX "stock_movements_order_once_uq" ON "stock_movements" USING btree ("reference_type","reference_id","ingredient_id","reason") WHERE "stock_movements"."reason" in ('order_consumed', 'order_restored');--> statement-breakpoint
CREATE INDEX "customer_consents_customer_idx" ON "customer_consents" USING btree ("customer_id","purpose","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "expense_categories_org_name_uq" ON "expense_categories" USING btree ("organization_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "ingredients_org_name_uq" ON "ingredients" USING btree ("organization_id",lower("name"));--> statement-breakpoint
ALTER TABLE "customer_consents" ADD CONSTRAINT "customer_consents_purpose_chk" CHECK ("customer_consents"."purpose" in ('marketing_sms', 'receipt_whatsapp', 'loyalty'));--> statement-breakpoint
ALTER TABLE "loyalty_ledgers" ADD CONSTRAINT "loyalty_ledgers_change_chk" CHECK ("loyalty_ledgers"."points_change" <> 0);--> statement-breakpoint
ALTER TABLE "loyalty_ledgers" ADD CONSTRAINT "loyalty_ledgers_reason_chk" CHECK ("loyalty_ledgers"."reason" in ('order_earned', 'reward_redeemed', 'manual_adjustment', 'bonus'));--> statement-breakpoint
ALTER TABLE "org_customers" ADD CONSTRAINT "org_customers_balance_chk" CHECK ("org_customers"."loyalty_balance" >= 0);--> statement-breakpoint
ALTER TABLE "expense_entries" ADD CONSTRAINT "expense_entries_approval_chk" CHECK ("expense_entries"."approval_status" in ('not_required', 'pending', 'approved', 'rejected'));--> statement-breakpoint
ALTER TABLE "expense_entries" ADD CONSTRAINT "expense_entries_amount_chk" CHECK ("expense_entries"."amount_paise" > 0);--> statement-breakpoint
ALTER TABLE "expense_entries" ADD CONSTRAINT "expense_entries_decider_chk" CHECK ("expense_entries"."decided_by_id" is null or "expense_entries"."decided_by_id" <> "expense_entries"."created_by_id");--> statement-breakpoint
ALTER TABLE "ingredients" ADD CONSTRAINT "ingredients_unit_chk" CHECK ("ingredients"."unit" in ('g', 'kg', 'ml', 'l', 'pcs'));--> statement-breakpoint
ALTER TABLE "ingredients" ADD CONSTRAINT "ingredients_cost_chk" CHECK ("ingredients"."cost_paise_per_unit" >= 0);--> statement-breakpoint
ALTER TABLE "ingredients" ADD CONSTRAINT "ingredients_threshold_chk" CHECK ("ingredients"."min_stock_threshold" >= 0);--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_qty_chk" CHECK ("recipes"."quantity_required" > 0);--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_reason_chk" CHECK ("stock_movements"."reason" in ('opening', 'purchase_receipt', 'order_consumed', 'order_restored', 'waste', 'adjustment', 'transfer_in', 'transfer_out'));--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_nonzero_chk" CHECK ("stock_movements"."quantity_change" <> 0);--> statement-breakpoint
CREATE POLICY "coupon_redemptions_branch" ON "coupon_redemptions" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end)) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end));--> statement-breakpoint
CREATE POLICY "coupon_redemptions_platform_read" ON "coupon_redemptions" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "coupons_tenant" ON "coupons" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "coupons_platform_read" ON "coupons" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "customer_bill_links_branch" ON "customer_bill_links" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end)) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end));--> statement-breakpoint
CREATE POLICY "customer_bill_links_platform_read" ON "customer_bill_links" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "guest_feedback_branch" ON "guest_feedback" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end)) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end));--> statement-breakpoint
CREATE POLICY "guest_feedback_platform_read" ON "guest_feedback" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "loyalty_rules_tenant" ON "loyalty_rules" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "loyalty_rules_platform_read" ON "loyalty_rules" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "api_keys_tenant" ON "api_keys" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "api_keys_system" ON "api_keys" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
CREATE POLICY "api_keys_platform_read" ON "api_keys" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "webhook_deliveries_tenant" ON "webhook_deliveries" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "webhook_deliveries_system" ON "webhook_deliveries" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
CREATE POLICY "webhook_deliveries_platform_read" ON "webhook_deliveries" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "webhook_endpoints_tenant" ON "webhook_endpoints" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "webhook_endpoints_system" ON "webhook_endpoints" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (current_setting('app.system', true) = 'on') WITH CHECK (current_setting('app.system', true) = 'on');--> statement-breakpoint
CREATE POLICY "webhook_endpoints_platform_read" ON "webhook_endpoints" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "back_office_settings_tenant" ON "back_office_settings" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "back_office_settings_platform_read" ON "back_office_settings" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "print_jobs_branch" ON "print_jobs" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end)) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end));--> statement-breakpoint
CREATE POLICY "print_jobs_platform_read" ON "print_jobs" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "printers_branch" ON "printers" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end)) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end));--> statement-breakpoint
CREATE POLICY "printers_platform_read" ON "printers" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "purchase_order_counters_tenant" ON "purchase_order_counters" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "purchase_order_counters_platform_read" ON "purchase_order_counters" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "purchase_order_lines_branch" ON "purchase_order_lines" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end)) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end));--> statement-breakpoint
CREATE POLICY "purchase_order_lines_platform_read" ON "purchase_order_lines" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "purchase_orders_branch" ON "purchase_orders" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end)) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end));--> statement-breakpoint
CREATE POLICY "purchase_orders_platform_read" ON "purchase_orders" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "supplier_invoices_branch" ON "supplier_invoices" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end)) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid and (case when current_setting('app.branch_ids', true) = '*' then true else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end));--> statement-breakpoint
CREATE POLICY "supplier_invoices_platform_read" ON "supplier_invoices" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "suppliers_tenant" ON "suppliers" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "suppliers_platform_read" ON "suppliers" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "menu_category_translations_tenant" ON "menu_category_translations" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "menu_category_translations_platform_read" ON "menu_category_translations" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "menu_item_translations_tenant" ON "menu_item_translations" AS PERMISSIVE FOR ALL TO "kaleva_app" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "menu_item_translations_platform_read" ON "menu_item_translations" AS PERMISSIVE FOR SELECT TO "kaleva_platform" USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
ALTER POLICY "customer_consents_platform_read" ON "customer_consents" TO kaleva_platform USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
ALTER POLICY "loyalty_ledgers_platform_read" ON "loyalty_ledgers" TO kaleva_platform USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
ALTER POLICY "org_customers_platform_read" ON "org_customers" TO kaleva_platform USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
ALTER POLICY "expense_categories_platform_read" ON "expense_categories" TO kaleva_platform USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
ALTER POLICY "expense_entries_platform_read" ON "expense_entries" TO kaleva_platform USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
ALTER POLICY "ingredients_platform_read" ON "ingredients" TO kaleva_platform USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
ALTER POLICY "recipes_platform_read" ON "recipes" TO kaleva_platform USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
ALTER POLICY "stock_locations_platform_read" ON "stock_locations" TO kaleva_platform USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
ALTER POLICY "stock_movements_platform_read" ON "stock_movements" TO kaleva_platform USING (organization_id = nullif(current_setting('app.org_id', true), '')::uuid);