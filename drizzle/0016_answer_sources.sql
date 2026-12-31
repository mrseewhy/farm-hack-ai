CREATE TABLE "assessment_sources" (
	"assessment_id" integer NOT NULL,
	"article_id" integer NOT NULL,
	CONSTRAINT "assessment_sources_assessment_id_article_id_pk" PRIMARY KEY("assessment_id","article_id")
);
--> statement-breakpoint
ALTER TABLE "assessments" ADD COLUMN "details" jsonb;--> statement-breakpoint
ALTER TABLE "assessment_sources" ADD CONSTRAINT "assessment_sources_assessment_id_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."assessments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_sources" ADD CONSTRAINT "assessment_sources_article_id_knowledge_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."knowledge_articles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assessment_sources_article_id_idx" ON "assessment_sources" USING btree ("article_id");