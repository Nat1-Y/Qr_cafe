-- The owner's bulk receipt check: each bank transfer receipt found good, once per business.
-- Safe to run twice.
CREATE TABLE IF NOT EXISTS "receipt_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"method" varchar(20) NOT NULL,
	"reference" varchar(80) NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"paid_at" timestamp with time zone NOT NULL,
	"payer" varchar(200),
	"file_name" varchar(200),
	"receipt" jsonb,
	"checked_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "receipt_checks" ADD CONSTRAINT "receipt_checks_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "receipt_checks" ADD CONSTRAINT "receipt_checks_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "receipt_checks" ADD CONSTRAINT "receipt_checks_checked_by_users_id_fk" FOREIGN KEY ("checked_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "receipt_checks_reference_idx" ON "receipt_checks" USING btree ("business_id","method","reference");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "receipt_checks_branch_created_idx" ON "receipt_checks" USING btree ("branch_id","created_at");
