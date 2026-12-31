CREATE TABLE "answer_pauses" (
	"id" serial PRIMARY KEY NOT NULL,
	"reason" text NOT NULL,
	"paused_by" text NOT NULL,
	"paused_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resumed_by" text,
	"resumed_at" timestamp with time zone,
	"resume_note" text,
	CONSTRAINT "answer_pauses_resumed_check" CHECK (("answer_pauses"."resumed_at" is null) = ("answer_pauses"."resumed_by" is null)
    and ("answer_pauses"."resumed_at" is null) = ("answer_pauses"."resume_note" is null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "answer_pauses_one_open" ON "answer_pauses" USING btree (("resumed_at" is null)) WHERE "answer_pauses"."resumed_at" is null;