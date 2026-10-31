ALTER TABLE "bills" ADD COLUMN "written_off_paise" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "written_off_reason" text;--> statement-breakpoint
ALTER TABLE "daily_closes" ADD COLUMN "written_off_paise" bigint DEFAULT 0 NOT NULL;