DROP INDEX "entitlement_overrides_org_key_uq";--> statement-breakpoint
ALTER TABLE "entitlement_overrides" ADD COLUMN "kind" text DEFAULT 'entitlement' NOT NULL;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "prices" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "entitlement_overrides_org_kind_key_uq" ON "entitlement_overrides" USING btree ("organization_id","kind","feature_key");--> statement-breakpoint
CREATE INDEX "subscription_payments_promo_idx" ON "subscription_payments" USING btree ("promo_code_id","organization_id") WHERE "subscription_payments"."promo_code_id" is not null and "subscription_payments"."applied_at" is not null;--> statement-breakpoint
ALTER TABLE "entitlement_overrides" ADD CONSTRAINT "entitlement_overrides_kind_chk" CHECK ("entitlement_overrides"."kind" in ('entitlement', 'flag'));--> statement-breakpoint
ALTER TABLE "entitlement_overrides" ADD CONSTRAINT "entitlement_overrides_flag_chk" CHECK ("entitlement_overrides"."kind" <> 'flag' or "entitlement_overrides"."limit_value" is null);--> statement-breakpoint
ALTER TABLE "plans" ADD CONSTRAINT "plans_prices_chk" CHECK (jsonb_typeof("plans"."prices") = 'array' and jsonb_array_length("plans"."prices") <= 50);--> statement-breakpoint
-- Platform merge, step 1 (issue #103, docs/schema-reduction-plan.md). Existing rows move into their new homes. The old tables stay
-- until a later migration drops them, so the copy can be checked first. Nothing here changes or deletes an old row.
-- Prices: one entry per length, on the product.
UPDATE "plans" p SET "prices" = COALESCE((SELECT jsonb_agg(jsonb_build_object('durationDays', pp."duration_days", 'pricePaise', pp."price_paise", 'active', pp."active") ORDER BY pp."duration_days") FROM "plan_prices" pp WHERE pp."plan_id" = p."id"), '[]'::jsonb);--> statement-breakpoint
-- Per-restaurant flag overrides become overrides of kind 'flag', keeping their ids and dates.
INSERT INTO "entitlement_overrides" ("id", "organization_id", "kind", "feature_key", "limit_value", "enabled", "created_at", "updated_at") SELECT f."id", f."organization_id", 'flag', f."flag_key", NULL, f."enabled", f."created_at", f."updated_at" FROM "feature_flag_overrides" f ON CONFLICT DO NOTHING;--> statement-breakpoint
-- Global flag defaults become platform settings named flag.<key>, so a default the platform changed is kept. The built-in defaults are in code.
INSERT INTO "platform_settings" ("id", "key", "value", "created_at", "updated_at") SELECT gen_random_uuid(), 'flag.' || f."key", CASE WHEN f."default_bool" THEN 'on' ELSE 'off' END, f."created_at", f."updated_at" FROM "feature_flags" f ON CONFLICT DO NOTHING;--> statement-breakpoint
-- A redemption is now a payment that used a code and was applied. Make sure every old redemption is visible on its payment.
UPDATE "subscription_payments" p SET "promo_code_id" = r."promo_code_id", "promo_code" = COALESCE(p."promo_code", (SELECT c."code" FROM "promo_codes" c WHERE c."id" = r."promo_code_id")) FROM "promo_redemptions" r WHERE r."payment_id" = p."id" AND p."promo_code_id" IS NULL;
