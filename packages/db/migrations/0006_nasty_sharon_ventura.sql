CREATE TABLE "redline_threads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"redline_id" uuid NOT NULL,
	"author_id" text NOT NULL,
	"author_display_name" text NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"edited_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "redlines" ADD COLUMN "author_display_name" text NOT NULL;--> statement-breakpoint
ALTER TABLE "redline_threads" ADD CONSTRAINT "redline_threads_redline_id_redlines_id_fk" FOREIGN KEY ("redline_id") REFERENCES "public"."redlines"("id") ON DELETE cascade ON UPDATE no action;