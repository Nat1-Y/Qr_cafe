-- The guest page's pictures: each café's logo and its menu item photos,
-- uploaded by the owner. Kept out of menu_items so the tills' menu sync
-- stays small.
CREATE TABLE "branch_images" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"kind" varchar(20) NOT NULL,
	"ref_id" uuid NOT NULL,
	"mime" varchar(40) NOT NULL,
	"data" text NOT NULL,
	"bytes" integer NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "branch_images" ADD CONSTRAINT "branch_images_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_images" ADD CONSTRAINT "branch_images_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "branch_images_ref_idx" ON "branch_images" USING btree ("branch_id","kind","ref_id");