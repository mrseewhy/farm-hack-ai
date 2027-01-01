CREATE TABLE "question_metrics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"message_id" integer,
	"channel" text NOT NULL,
	"language" text NOT NULL,
	"first" boolean NOT NULL,
	"asked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ready_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"answered_at" timestamp with time zone,
	"visible_ms" integer,
	CONSTRAINT "question_metrics_message_id_unique" UNIQUE("message_id")
);
--> statement-breakpoint
CREATE TABLE "scheduled_runs" (
	"job" text PRIMARY KEY NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"ok" boolean
);
--> statement-breakpoint
CREATE TABLE "service_operators" (
	"duty" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"set_by" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_operators_duty_check" CHECK ("service_operators"."duty" in ('operator', 'backup'))
);
--> statement-breakpoint
ALTER TABLE "ai_events" ADD COLUMN "case_id" uuid;--> statement-breakpoint
ALTER TABLE "operational_alerts" ADD COLUMN "open" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "operational_alerts" ADD COLUMN "message" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "operational_alerts" ADD COLUMN "send_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "operational_alerts" ADD COLUMN "delivered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "operational_alerts" ADD COLUMN "taken_by" text;--> statement-breakpoint
ALTER TABLE "operational_alerts" ADD COLUMN "taken_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "operational_alerts" ADD COLUMN "escalated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "operational_alerts" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "question_metrics" ADD CONSTRAINT "question_metrics_message_id_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "question_metrics_asked_idx" ON "question_metrics" USING btree ("asked_at");--> statement-breakpoint
CREATE UNIQUE INDEX "operational_alerts_one_open" ON "operational_alerts" USING btree ("alert_key") WHERE "operational_alerts"."open";