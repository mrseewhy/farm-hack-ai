DROP INDEX "conversations_history_idx";--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "public_id" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "message_images" ADD COLUMN "public_id" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "public_id" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "safety_reviews" ADD COLUMN "public_id" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
CREATE INDEX "conversations_history_idx" ON "conversations" USING btree ("user_id","updated_at" DESC NULLS FIRST,"public_id" DESC NULLS FIRST);--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_public_id_unique" UNIQUE("public_id");--> statement-breakpoint
ALTER TABLE "message_images" ADD CONSTRAINT "message_images_public_id_unique" UNIQUE("public_id");--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_public_id_unique" UNIQUE("public_id");--> statement-breakpoint
ALTER TABLE "safety_reviews" ADD CONSTRAINT "safety_reviews_public_id_unique" UNIQUE("public_id");