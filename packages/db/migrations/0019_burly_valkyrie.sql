CREATE TYPE "public"."analysis_type" AS ENUM('full', 'delta');--> statement-breakpoint
ALTER TABLE "contract_ai_analyses" DROP CONSTRAINT "uq_ai_analysis";--> statement-breakpoint
ALTER TABLE "contracts" ADD COLUMN "party_map" jsonb;--> statement-breakpoint
ALTER TABLE "contracts" ADD COLUMN "review_intent" text;--> statement-breakpoint
ALTER TABLE "contracts" ADD COLUMN "initial_baseline_date" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "contract_ai_analyses" ADD COLUMN "analysis_type" "analysis_type" DEFAULT 'full' NOT NULL;--> statement-breakpoint
ALTER TABLE "contract_ai_analyses" ADD COLUMN "baseline_date" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "contract_ai_analyses" ADD COLUMN "party_filter" text;--> statement-breakpoint
ALTER TABLE "contract_ai_analyses" ADD COLUMN "change_summary" jsonb;--> statement-breakpoint
CREATE INDEX "idx_ai_analyses_dedup" ON "contract_ai_analyses" USING btree ("contract_id","doc_version","feature","party");