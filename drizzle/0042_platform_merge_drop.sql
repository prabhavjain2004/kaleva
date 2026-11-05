-- Platform merge, step 2 (issue #103). Drops the tables whose rows migration 0041 copied. It refuses to run, and changes nothing, if any
-- row is missing from its new home, so a copy that did not complete can never be followed by a drop.
DO $$
DECLARE
  missing integer;
BEGIN
  SELECT count(*) INTO missing FROM "plans" p WHERE jsonb_array_length(p."prices") <> (SELECT count(*) FROM "plan_prices" pp WHERE pp."plan_id" = p."id");
  IF missing > 0 THEN RAISE EXCEPTION 'plan_prices: % product(s) have a price list that differs from plan_prices. Nothing was dropped.', missing; END IF;

  SELECT count(*) INTO missing FROM "plan_prices" pp JOIN "plans" p ON p."id" = pp."plan_id"
    WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p."prices") e(value) WHERE (e.value->>'durationDays')::int = pp."duration_days" AND (e.value->>'pricePaise')::bigint = pp."price_paise" AND (e.value->>'active')::boolean = pp."active");
  IF missing > 0 THEN RAISE EXCEPTION 'plan_prices: % price(s) are missing or different on their product. Nothing was dropped.', missing; END IF;

  SELECT count(*) INTO missing FROM "feature_flag_overrides" f
    WHERE NOT EXISTS (SELECT 1 FROM "entitlement_overrides" o WHERE o."organization_id" = f."organization_id" AND o."kind" = 'flag' AND o."feature_key" = f."flag_key" AND o."enabled" = f."enabled");
  IF missing > 0 THEN RAISE EXCEPTION 'feature_flag_overrides: % override(s) are missing or different in entitlement_overrides. Nothing was dropped.', missing; END IF;

  SELECT count(*) INTO missing FROM "feature_flags" f
    WHERE NOT EXISTS (SELECT 1 FROM "platform_settings" s WHERE s."key" = 'flag.' || f."key");
  IF missing > 0 THEN RAISE EXCEPTION 'feature_flags: % flag default(s) are missing from platform_settings. Nothing was dropped.', missing; END IF;

  SELECT count(*) INTO missing FROM "promo_redemptions" r
    WHERE NOT EXISTS (SELECT 1 FROM "subscription_payments" p WHERE p."id" = r."payment_id" AND p."promo_code_id" = r."promo_code_id" AND p."applied_at" IS NOT NULL);
  IF missing > 0 THEN RAISE EXCEPTION 'promo_redemptions: % redemption(s) are not an applied payment that used the code. Nothing was dropped.', missing; END IF;
END $$;--> statement-breakpoint
DROP POLICY "feature_flag_overrides_tenant" ON "feature_flag_overrides" CASCADE;--> statement-breakpoint
DROP POLICY "feature_flag_overrides_platform" ON "feature_flag_overrides" CASCADE;--> statement-breakpoint
DROP TABLE "feature_flag_overrides" CASCADE;--> statement-breakpoint
DROP TABLE "feature_flags" CASCADE;--> statement-breakpoint
DROP TABLE "plan_prices" CASCADE;--> statement-breakpoint
DROP POLICY "promo_redemptions_tenant" ON "promo_redemptions" CASCADE;--> statement-breakpoint
DROP POLICY "promo_redemptions_system" ON "promo_redemptions" CASCADE;--> statement-breakpoint
DROP POLICY "promo_redemptions_platform" ON "promo_redemptions" CASCADE;--> statement-breakpoint
DROP TABLE "promo_redemptions" CASCADE;