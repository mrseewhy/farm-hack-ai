CREATE TABLE "enquiry_plans" (
	"enquiry_id" integer PRIMARY KEY NOT NULL,
	"owner_id" text,
	"next_step" text DEFAULT '' NOT NULL,
	"next_on" date,
	"stage" text,
	"cases" integer,
	"paid_naira" integer,
	"decide_on" date,
	"updated_by" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "enquiry_plans_amounts_check" CHECK (coalesce("enquiry_plans"."cases", 0) >= 0 and coalesce("enquiry_plans"."paid_naira", 0) >= 0)
);
--> statement-breakpoint
ALTER TABLE "enquiries" ADD COLUMN "replied_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "enquiry_plans" ADD CONSTRAINT "enquiry_plans_enquiry_id_enquiries_id_fk" FOREIGN KEY ("enquiry_id") REFERENCES "public"."enquiries"("id") ON DELETE cascade ON UPDATE no action;