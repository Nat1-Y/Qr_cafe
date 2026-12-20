ALTER TABLE "store_requests" ADD COLUMN IF NOT EXISTS "fb_check" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "store_requests" ADD COLUMN IF NOT EXISTS "checked_by" uuid;--> statement-breakpoint
ALTER TABLE "store_requests" ADD COLUMN IF NOT EXISTS "checked_at" timestamp;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "store_requests" ADD CONSTRAINT "store_requests_checked_by_users_id_fk" FOREIGN KEY ("checked_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
