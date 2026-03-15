ALTER TABLE "redlines" ADD COLUMN "group_id" uuid;--> statement-breakpoint
CREATE INDEX "redlines_group_idx" ON "redlines" USING btree ("group_id");