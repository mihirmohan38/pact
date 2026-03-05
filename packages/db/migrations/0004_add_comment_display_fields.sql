ALTER TABLE "comment_threads" ADD COLUMN "author_display_name" text NOT NULL;--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "author_display_name" text NOT NULL;--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "is_imported" boolean DEFAULT false NOT NULL;