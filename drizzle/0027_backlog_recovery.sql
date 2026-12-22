ALTER TABLE "backlog_items" ADD COLUMN "attempts" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "backlogs" ADD COLUMN "revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE "backlog_items" SET "attempts" = jsonb_build_array("run_id") WHERE "run_id" IS NOT NULL;--> statement-breakpoint
-- PostgreSQL must check uniqueness after both sides of a swap have moved.
ALTER TABLE "backlog_items" DROP CONSTRAINT "backlog_items_backlog_ordinal_unique",
 ADD CONSTRAINT "backlog_items_backlog_ordinal_unique" UNIQUE ("backlog_id", "ordinal") DEFERRABLE INITIALLY IMMEDIATE;
