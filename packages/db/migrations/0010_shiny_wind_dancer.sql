ALTER TABLE "comment_threads" ADD COLUMN "visibility" text DEFAULT 'internal' NOT NULL;--> statement-breakpoint
ALTER TABLE "comment_threads" ADD COLUMN "party" text DEFAULT 'internal' NOT NULL;--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "party" text DEFAULT 'internal' NOT NULL;--> statement-breakpoint
ALTER TABLE "redline_threads" ADD COLUMN "visibility" text DEFAULT 'internal' NOT NULL;--> statement-breakpoint
ALTER TABLE "redline_threads" ADD COLUMN "party" text DEFAULT 'internal' NOT NULL;