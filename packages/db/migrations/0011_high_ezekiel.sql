CREATE TABLE "contract_ai_analyses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"contract_id" uuid NOT NULL,
	"doc_version" text NOT NULL,
	"feature" text NOT NULL,
	"party" text NOT NULL,
	"result" jsonb NOT NULL,
	"model" text NOT NULL,
	"input_tokens" integer NOT NULL,
	"output_tokens" integer NOT NULL,
	"duration_ms" integer NOT NULL,
	"triggered_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_ai_analysis" UNIQUE("contract_id","doc_version","feature","party")
);
--> statement-breakpoint
ALTER TABLE "contract_ai_analyses" ADD CONSTRAINT "contract_ai_analyses_contract_id_contracts_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contracts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_ai_analyses_contract" ON "contract_ai_analyses" USING btree ("contract_id");--> statement-breakpoint
CREATE INDEX "idx_ai_analyses_lookup" ON "contract_ai_analyses" USING btree ("contract_id","doc_version");