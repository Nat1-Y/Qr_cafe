-- How each business looks once its people sign in: logo + one brand colour.
-- No row = the platform's own look (NYT Software Solutions).
CREATE TABLE "business_branding" (
	"business_id" uuid PRIMARY KEY NOT NULL,
	"brand_color" varchar(7),
	"logo_mime" varchar(40),
	"logo_data" text,
	"logo_bytes" integer,
	"logo_updated_at" timestamp,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "business_branding" ADD CONSTRAINT "business_branding_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;