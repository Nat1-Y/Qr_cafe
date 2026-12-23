ALTER TABLE "store_request_items" ADD COLUMN IF NOT EXISTS "unit_price" numeric(12, 2);--> statement-breakpoint
ALTER TABLE "store_request_items" ADD COLUMN IF NOT EXISTS "line_total" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "store_request_items" ADD COLUMN IF NOT EXISTS "bought" boolean;--> statement-breakpoint
ALTER TABLE "store_requests" ADD COLUMN IF NOT EXISTS "flow_a" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "store_requests" ADD COLUMN IF NOT EXISTS "buy_ok_by" uuid;--> statement-breakpoint
ALTER TABLE "store_requests" ADD COLUMN IF NOT EXISTS "buy_ok_at" timestamp;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "store_requests" ADD CONSTRAINT "store_requests_buy_ok_by_users_id_fk" FOREIGN KEY ("buy_ok_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
