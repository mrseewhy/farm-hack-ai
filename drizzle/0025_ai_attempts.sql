ALTER TABLE "ai_events" ADD COLUMN "unreported_calls" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "ai_attempts" integer DEFAULT 0 NOT NULL;