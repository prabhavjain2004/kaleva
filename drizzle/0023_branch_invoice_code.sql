ALTER TABLE "branches" ADD COLUMN "invoice_code" text;--> statement-breakpoint
UPDATE "branches" AS b SET "invoice_code" = 'B' || n.rn FROM (SELECT "id", row_number() OVER (PARTITION BY "organization_id" ORDER BY "created_at", "id") AS rn FROM "branches") AS n WHERE n."id" = b."id";--> statement-breakpoint
ALTER TABLE "branches" ALTER COLUMN "invoice_code" SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "branches_org_invoice_code_uq" ON "branches" USING btree ("organization_id","invoice_code");
