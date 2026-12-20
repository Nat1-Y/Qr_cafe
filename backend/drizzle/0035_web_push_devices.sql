-- Phones that show alerts while the web app is closed (Web Push).
-- Safe to run twice.
CREATE TABLE IF NOT EXISTS "web_push_devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" varchar(200) NOT NULL,
	"auth" varchar(100) NOT NULL,
	"language" varchar(5) DEFAULT 'am' NOT NULL,
	"app" varchar(20) DEFAULT 'dashboard' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "web_push_devices" ADD CONSTRAINT "web_push_devices_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "web_push_devices_endpoint_idx" ON "web_push_devices" USING btree ("endpoint");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "web_push_devices_user_idx" ON "web_push_devices" USING btree ("user_id");
