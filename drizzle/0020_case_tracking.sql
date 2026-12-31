CREATE TABLE "case_updates" (
	"id" serial PRIMARY KEY NOT NULL,
	"assessment_id" integer NOT NULL,
	"admin_id" text NOT NULL,
	"seen_review_id" integer NOT NULL,
	"contact" text NOT NULL,
	"visit" text NOT NULL,
	"next_check" date,
	"note" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "case_updates_closed_check" CHECK ("case_updates"."next_check" is not null or "case_updates"."visit" in ('not_needed', 'done'))
);
--> statement-breakpoint
CREATE TABLE "contact_permissions" (
	"assessment_id" integer PRIMARY KEY NOT NULL,
	"method" text NOT NULL,
	"contact" text,
	"agreed_at" timestamp DEFAULT now() NOT NULL,
	"ended_at" timestamp,
	CONSTRAINT "contact_permissions_ended_check" CHECK (("contact_permissions"."contact" is null) = ("contact_permissions"."ended_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "safety_reviews" ADD COLUMN "shown_at" timestamp;--> statement-breakpoint
ALTER TABLE "safety_reviews" ADD COLUMN "acknowledged_at" timestamp;--> statement-breakpoint
ALTER TABLE "case_updates" ADD CONSTRAINT "case_updates_assessment_id_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."assessments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contact_permissions" ADD CONSTRAINT "contact_permissions_assessment_id_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."assessments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "case_updates_assessment_id_idx" ON "case_updates" USING btree ("assessment_id");