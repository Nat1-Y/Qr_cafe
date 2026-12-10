-- Pay by transfer: a guest's receipt photo and the checked telebirr/CBE transaction.
-- Safe to run twice.
CREATE TABLE IF NOT EXISTS "transfer_receipts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"intent_id" uuid NOT NULL,
	"method" varchar(20),
	"reference" varchar(80),
	"status" varchar(20) DEFAULT 'photo' NOT NULL,
	"photo_mime" varchar(40),
	"photo_data" text,
	"photo_bytes" integer,
	"receipt" jsonb,
	"attempts" jsonb,
	"verified_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "transfer_receipts" ADD CONSTRAINT "transfer_receipts_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "transfer_receipts" ADD CONSTRAINT "transfer_receipts_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "transfer_receipts" ADD CONSTRAINT "transfer_receipts_intent_id_payment_intents_id_fk" FOREIGN KEY ("intent_id") REFERENCES "public"."payment_intents"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "transfer_receipts_intent_idx" ON "transfer_receipts" USING btree ("intent_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "transfer_receipts_reference_idx" ON "transfer_receipts" USING btree ("method","reference") WHERE "transfer_receipts"."status" = 'verified';