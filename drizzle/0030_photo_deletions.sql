CREATE TABLE "photo_deletions" (
	"public_id" text PRIMARY KEY NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_try_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "retention_runs" ADD COLUMN "chats_waiting" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "retention_runs" ADD COLUMN "photos_waiting" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX "photo_deletions_next_try_idx" ON "photo_deletions" USING btree ("next_try_at");--> statement-breakpoint
CREATE FUNCTION list_photo_for_deletion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO photo_deletions (public_id) VALUES (OLD.cloudinary_public_id) ON CONFLICT (public_id) DO NOTHING;
  RETURN NULL;
END $$;
--> statement-breakpoint
-- Covers every way a photo's record can go, including deleting a chat or an account.
CREATE TRIGGER message_images_deleted AFTER DELETE ON message_images
FOR EACH ROW EXECUTE FUNCTION list_photo_for_deletion();
