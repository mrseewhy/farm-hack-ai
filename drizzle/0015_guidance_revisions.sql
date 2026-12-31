ALTER TABLE "knowledge_articles" ADD COLUMN "revision" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
UPDATE "knowledge_articles" SET "problem" = regexp_replace(btrim("problem"), '\s+', ' ', 'g')
WHERE "problem" <> regexp_replace(btrim("problem"), '\s+', ' ', 'g');--> statement-breakpoint
-- Number existing rows for each crop and problem, oldest first.
UPDATE "knowledge_articles" a SET "revision" = n.revision FROM (
  SELECT id, row_number() OVER (PARTITION BY crop, lower(problem) ORDER BY created_at, id) AS revision
  FROM "knowledge_articles"
) n WHERE n.id = a.id AND n.revision <> 1;--> statement-breakpoint
-- Keep the latest published and the latest open row. Earlier ones become history.
UPDATE "knowledge_articles" a SET "status" = 'superseded' FROM (
  SELECT id, row_number() OVER (
    PARTITION BY crop, lower(problem), status = 'published' ORDER BY updated_at DESC, id DESC
  ) AS place FROM "knowledge_articles" WHERE status IN ('draft', 'in_review', 'published')
) d WHERE d.id = a.id AND d.place > 1;--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_articles_revision_unique" ON "knowledge_articles" USING btree ("crop",lower("problem"),"revision");--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_articles_one_published" ON "knowledge_articles" USING btree ("crop",lower("problem")) WHERE "knowledge_articles"."status" = 'published';--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_articles_one_open" ON "knowledge_articles" USING btree ("crop",lower("problem")) WHERE "knowledge_articles"."status" in ('draft', 'in_review');--> statement-breakpoint
ALTER TABLE "knowledge_articles" ADD CONSTRAINT "knowledge_articles_status_known" CHECK ("knowledge_articles"."status" in ('draft', 'in_review', 'published', 'superseded', 'retired'));