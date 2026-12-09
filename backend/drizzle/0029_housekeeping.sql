-- Housekeeping: the cafe cleaning list and who did each job when.
-- Safe to run twice.
CREATE TABLE IF NOT EXISTS "housekeeping_done" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"done_by" uuid,
	"done_at" timestamp DEFAULT now() NOT NULL,
	"note" text
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "housekeeping_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"name" varchar(120) NOT NULL,
	"place" varchar(80),
	"how_often" varchar(10) DEFAULT 'day' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"removed_at" timestamp
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "housekeeping_done" ADD CONSTRAINT "housekeeping_done_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "housekeeping_done" ADD CONSTRAINT "housekeeping_done_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "housekeeping_done" ADD CONSTRAINT "housekeeping_done_job_id_housekeeping_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."housekeeping_jobs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "housekeeping_done" ADD CONSTRAINT "housekeeping_done_done_by_users_id_fk" FOREIGN KEY ("done_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "housekeeping_jobs" ADD CONSTRAINT "housekeeping_jobs_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "housekeeping_jobs" ADD CONSTRAINT "housekeeping_jobs_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "housekeeping_done_job_idx" ON "housekeeping_done" USING btree ("job_id","done_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "housekeeping_done_branch_date_idx" ON "housekeeping_done" USING btree ("branch_id","done_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "housekeeping_jobs_branch_idx" ON "housekeeping_jobs" USING btree ("branch_id");
