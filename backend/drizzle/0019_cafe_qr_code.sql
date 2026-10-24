-- One QR code per café (branches.qr_token): guests scan it and pick their
-- table in the app. The volatile default gives every existing branch its own
-- token when the column is added, so nothing needs backfilling. Sessions are
-- now per café, so customer_sessions.table_id is just the last table ordered from.
ALTER TABLE "customer_sessions" DROP CONSTRAINT "customer_sessions_table_id_dining_tables_id_fk";
--> statement-breakpoint
ALTER TABLE "customer_sessions" ALTER COLUMN "table_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "qr_token" varchar(64) DEFAULT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') NOT NULL;--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "qr_rotated_at" timestamp;--> statement-breakpoint
ALTER TABLE "customer_sessions" ADD CONSTRAINT "customer_sessions_table_id_dining_tables_id_fk" FOREIGN KEY ("table_id") REFERENCES "public"."dining_tables"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "branches_qr_token_idx" ON "branches" USING btree ("qr_token");
