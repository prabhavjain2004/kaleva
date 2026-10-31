ALTER TABLE "online_payment_attempts" DROP CONSTRAINT "online_attempts_status_chk";--> statement-breakpoint
ALTER TABLE "payments" ALTER COLUMN "recorded_by_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "online_payment_attempts" ADD CONSTRAINT "online_attempts_status_chk" CHECK ("online_payment_attempts"."status" in ('created', 'paid', 'failed', 'expired', 'refund_needed'));