ALTER TABLE "conversations" ALTER COLUMN "crop" SET DEFAULT 'plant';--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "crop" text DEFAULT 'plant' NOT NULL;--> statement-breakpoint
-- Use the shared crop IDs from lib/crops.ts for names typed before they existed.
UPDATE "conversations" SET "crop" = lower(regexp_replace(btrim("crop"), '\s+', ' ', 'g'))
  WHERE "crop" <> lower(regexp_replace(btrim("crop"), '\s+', ' ', 'g'));
--> statement-breakpoint
UPDATE "knowledge_articles" SET "crop" = CASE lower(btrim("crop"))
    WHEN 'tomatoes' THEN 'tomato' WHEN 'peppers' THEN 'pepper'
    WHEN 'corn' THEN 'maize' WHEN 'yams' THEN 'yam'
    ELSE lower(regexp_replace(btrim("crop"), '\s+', ' ', 'g')) END
  WHERE "crop" NOT IN ('tomato', 'pepper', 'maize', 'cassava', 'yam');
--> statement-breakpoint
-- Until now a chat had one crop for its whole life, so its messages share it.
UPDATE "messages" SET "crop" = c."crop" FROM "conversations" c
  WHERE c."id" = "messages"."conversation_id" AND c."crop" <> 'plant';
