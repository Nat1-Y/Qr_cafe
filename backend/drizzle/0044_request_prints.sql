-- Papers for item and purchase requests, printed by the till the owner picks.
-- Safe to run twice.
CREATE TABLE IF NOT EXISTS "request_prints" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"printer" varchar(200) NOT NULL,
	"paper" jsonb NOT NULL,
	"status" varchar(12) DEFAULT 'waiting' NOT NULL,
	"tries" integer DEFAULT 0 NOT NULL,
	"error" text,
	"next_try_at" timestamp with time zone DEFAULT now() NOT NULL,
	"taken_at" timestamp with time zone,
	"printed_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "branch_devices" ADD COLUMN IF NOT EXISTS "printers" jsonb;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "request_prints" ADD CONSTRAINT "request_prints_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "request_prints" ADD CONSTRAINT "request_prints_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "request_prints" ADD CONSTRAINT "request_prints_device_id_branch_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."branch_devices"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "request_prints" ADD CONSTRAINT "request_prints_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "request_prints_device_idx" ON "request_prints" USING btree ("device_id","status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "request_prints_branch_idx" ON "request_prints" USING btree ("branch_id","created_at");
