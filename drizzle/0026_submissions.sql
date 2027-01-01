ALTER TABLE "messages" ADD COLUMN "submission_id" uuid;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "awaiting_photo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_submission_id_unique" UNIQUE("submission_id");