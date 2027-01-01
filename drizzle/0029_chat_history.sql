DROP INDEX "conversations_user_id_idx";--> statement-breakpoint
CREATE INDEX "conversations_history_idx" ON "conversations" USING btree ("user_id","updated_at" DESC NULLS FIRST,"id" DESC NULLS FIRST);