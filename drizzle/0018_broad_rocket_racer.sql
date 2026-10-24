ALTER TABLE "public_page_settings" ALTER COLUMN "published" SET DEFAULT true;
--> statement-breakpoint
UPDATE "public_page_settings" SET "published" = true WHERE "published" = false AND "created_at" = "updated_at";
