CREATE TABLE "housekeeping_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"step_id" uuid,
	"uploaded_by" uuid,
	"mime" varchar(40) NOT NULL,
	"data" text NOT NULL,
	"bytes" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "housekeeping_problem_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"problem_id" uuid NOT NULL,
	"kind" varchar(12) NOT NULL,
	"by_user" uuid,
	"to_user" uuid,
	"note" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "housekeeping_problems" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"place" varchar(80) NOT NULL,
	"status" varchar(10) DEFAULT 'open' NOT NULL,
	"sent_by" uuid,
	"sent_to" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"cleaned_at" timestamp,
	"removed_at" timestamp
);
--> statement-breakpoint
ALTER TABLE "housekeeping_photos" ADD CONSTRAINT "housekeeping_photos_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "housekeeping_photos" ADD CONSTRAINT "housekeeping_photos_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "housekeeping_photos" ADD CONSTRAINT "housekeeping_photos_step_id_housekeeping_problem_steps_id_fk" FOREIGN KEY ("step_id") REFERENCES "public"."housekeeping_problem_steps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "housekeeping_photos" ADD CONSTRAINT "housekeeping_photos_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "housekeeping_problem_steps" ADD CONSTRAINT "housekeeping_problem_steps_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "housekeeping_problem_steps" ADD CONSTRAINT "housekeeping_problem_steps_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "housekeeping_problem_steps" ADD CONSTRAINT "housekeeping_problem_steps_problem_id_housekeeping_problems_id_fk" FOREIGN KEY ("problem_id") REFERENCES "public"."housekeeping_problems"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "housekeeping_problem_steps" ADD CONSTRAINT "housekeeping_problem_steps_by_user_users_id_fk" FOREIGN KEY ("by_user") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "housekeeping_problem_steps" ADD CONSTRAINT "housekeeping_problem_steps_to_user_users_id_fk" FOREIGN KEY ("to_user") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "housekeeping_problems" ADD CONSTRAINT "housekeeping_problems_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "housekeeping_problems" ADD CONSTRAINT "housekeeping_problems_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "housekeeping_problems" ADD CONSTRAINT "housekeeping_problems_sent_by_users_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "housekeeping_problems" ADD CONSTRAINT "housekeeping_problems_sent_to_users_id_fk" FOREIGN KEY ("sent_to") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "housekeeping_photos_step_idx" ON "housekeeping_photos" USING btree ("step_id");--> statement-breakpoint
CREATE INDEX "housekeeping_photos_branch_idx" ON "housekeeping_photos" USING btree ("branch_id","created_at");--> statement-breakpoint
CREATE INDEX "housekeeping_problem_steps_problem_idx" ON "housekeeping_problem_steps" USING btree ("problem_id","created_at");--> statement-breakpoint
CREATE INDEX "housekeeping_problems_branch_idx" ON "housekeeping_problems" USING btree ("branch_id","status","updated_at");