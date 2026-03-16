CREATE TABLE "ai_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"contract_id" uuid NOT NULL,
	"doc_version" text NOT NULL,
	"text_hash" text NOT NULL,
	"party" text NOT NULL,
	"features" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"error" text,
	"feature_errors" jsonb,
	"triggered_by" text NOT NULL,
	"anthropic_batch_id" text,
	"anthropic_created_at" timestamp with time zone,
	"anthropic_ended_at" timestamp with time zone,
	"wall_clock_ms" integer,
	"anthropic_processing_ms" integer,
	"input_tokens" integer,
	"output_tokens" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "ai_jobs" ADD CONSTRAINT "ai_jobs_contract_id_contracts_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contracts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_ai_jobs_contract" ON "ai_jobs" USING btree ("contract_id");--> statement-breakpoint
CREATE INDEX "idx_ai_jobs_poll" ON "ai_jobs" USING btree ("id","status");--> statement-breakpoint
CREATE INDEX "idx_ai_jobs_latency" ON "ai_jobs" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "idx_ai_jobs_dedup" ON "ai_jobs" USING btree ("contract_id","doc_version","party","status");