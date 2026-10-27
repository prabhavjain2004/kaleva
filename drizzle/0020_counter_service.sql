ALTER TABLE "branch_counters" ADD COLUMN "last_token" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "token_number" integer;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "service_style" text;--> statement-breakpoint
CREATE UNIQUE INDEX "orders_token_active_uq" ON "orders" USING btree ("branch_id","token_number") WHERE "orders"."token_number" is not null and "orders"."status" in ('pending_confirmation', 'confirmed', 'in_preparation', 'ready');--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_token_chk" CHECK ("orders"."token_number" is null or "orders"."token_number" between 1 and 999);--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_service_style_chk" CHECK ("organizations"."service_style" is null or "organizations"."service_style" in ('table', 'counter', 'both'));