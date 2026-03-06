CREATE TABLE "invite_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"access_id" uuid NOT NULL,
	"token" uuid DEFAULT gen_random_uuid() NOT NULL,
	"used_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invite_tokens_token_unique" UNIQUE("token")
);
--> statement-breakpoint
ALTER TABLE "contract_accesses" ALTER COLUMN "granted_by" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "contract_accesses" ADD COLUMN "email" text NOT NULL;--> statement-breakpoint
ALTER TABLE "contract_accesses" ADD COLUMN "expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "contract_accesses" ADD COLUMN "revoked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "external_links" ADD COLUMN "label" text;--> statement-breakpoint
ALTER TABLE "invite_tokens" ADD CONSTRAINT "invite_tokens_access_id_contract_accesses_id_fk" FOREIGN KEY ("access_id") REFERENCES "public"."contract_accesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "invite_tokens_token_idx" ON "invite_tokens" USING btree ("token");--> statement-breakpoint
CREATE INDEX "contract_accesses_contract_idx" ON "contract_accesses" USING btree ("contract_id");--> statement-breakpoint
CREATE INDEX "contract_accesses_user_idx" ON "contract_accesses" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "contract_accesses_contract_email_uidx" ON "contract_accesses" USING btree ("contract_id","email");