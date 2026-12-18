CREATE TABLE "guest_prompts" (
	"ip" "inet" PRIMARY KEY NOT NULL,
	"message_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guest_prompts_message_id_unique" UNIQUE("message_id")
);
--> statement-breakpoint
ALTER TABLE "assessment_usage" ADD COLUMN "attempted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "guest_prompts" ADD CONSTRAINT "guest_prompts_message_id_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "guest_prompts_created_at_idx" ON "guest_prompts" USING btree ("created_at");