CREATE TABLE "crop_checks" (
	"assessment_id" integer PRIMARY KEY NOT NULL,
	"action" text NOT NULL,
	"change" text NOT NULL,
	"visit" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "crop_checks_known" CHECK ("crop_checks"."action" in ('followed', 'some', 'other', 'none', 'unknown')
    and "crop_checks"."change" in ('better', 'same', 'worse', 'unknown') and "crop_checks"."visit" in ('yes', 'no', 'unknown'))
);
--> statement-breakpoint
ALTER TABLE "question_metrics" ADD COLUMN "helpful" text;--> statement-breakpoint
ALTER TABLE "question_metrics" ADD COLUMN "action" text;--> statement-breakpoint
ALTER TABLE "question_metrics" ADD COLUMN "change" text;--> statement-breakpoint
ALTER TABLE "question_metrics" ADD COLUMN "visit" text;--> statement-breakpoint
ALTER TABLE "crop_checks" ADD CONSTRAINT "crop_checks_assessment_id_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."assessments"("id") ON DELETE cascade ON UPDATE no action;