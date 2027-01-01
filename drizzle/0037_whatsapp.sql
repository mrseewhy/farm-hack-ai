CREATE TABLE "link_taps" (
	"day" date NOT NULL,
	"link" text NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "link_taps_day_link_pk" PRIMARY KEY("day","link")
);
--> statement-breakpoint
CREATE TABLE "staffed_answers" (
	"id" serial PRIMARY KEY NOT NULL,
	"day" date NOT NULL,
	"language" text NOT NULL,
	"result" text NOT NULL,
	"minutes" integer NOT NULL,
	"conversation_id" integer,
	"added_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staffed_answers_minutes_check" CHECK ("staffed_answers"."minutes" between 0 and 1440)
);
--> statement-breakpoint
ALTER TABLE "staffed_answers" ADD CONSTRAINT "staffed_answers_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "staffed_answers_day_idx" ON "staffed_answers" USING btree ("day");