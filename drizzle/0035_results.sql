CREATE TABLE "service_costs" (
	"id" serial PRIMARY KEY NOT NULL,
	"day" date NOT NULL,
	"kind" text NOT NULL,
	"naira" integer NOT NULL,
	"minutes" integer,
	"note" text DEFAULT '' NOT NULL,
	"added_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_costs_amount_check" CHECK ("service_costs"."naira" >= 0 and ("service_costs"."minutes" is null or "service_costs"."minutes" >= 0))
);
--> statement-breakpoint
ALTER TABLE "question_metrics" ADD COLUMN "next_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "question_metrics" ADD COLUMN "returned_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "service_costs_day_idx" ON "service_costs" USING btree ("day");