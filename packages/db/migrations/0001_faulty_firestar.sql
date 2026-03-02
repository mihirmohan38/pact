ALTER TABLE "contract_accesses" ALTER COLUMN "is_external" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "contract_accesses" ALTER COLUMN "is_external" SET DATA TYPE boolean USING is_external::boolean;--> statement-breakpoint
ALTER TABLE "contract_accesses" ALTER COLUMN "is_external" SET DEFAULT false;