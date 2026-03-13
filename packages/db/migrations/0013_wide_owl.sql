ALTER TABLE "contracts" ADD COLUMN "user_party_name" text;--> statement-breakpoint
ALTER TABLE "contracts" ADD COLUMN "counterparty_name" text;--> statement-breakpoint
ALTER TABLE "contracts" ADD COLUMN "quick_scan" jsonb;