ALTER TABLE "contract_ai_analyses" ADD COLUMN "text_hash" text;--> statement-breakpoint
ALTER TABLE "contract_ai_analyses" ADD COLUMN "finding_actions" jsonb;--> statement-breakpoint
CREATE INDEX "idx_ai_analyses_staleness" ON "contract_ai_analyses" USING btree ("contract_id","feature","party","created_at");