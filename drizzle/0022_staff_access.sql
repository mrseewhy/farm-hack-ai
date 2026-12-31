CREATE TABLE "guidance_reviews" (
	"id" serial PRIMARY KEY NOT NULL,
	"article_id" integer NOT NULL,
	"reviewer_id" text NOT NULL,
	"reviewer_name" text NOT NULL,
	"decision" text NOT NULL,
	"notes" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "guidance_reviews_decision_check" CHECK ("guidance_reviews"."decision" in ('approved', 'changes'))
);
--> statement-breakpoint
ALTER TABLE "account_invitations" DROP CONSTRAINT "account_invitations_role_check";--> statement-breakpoint
ALTER TABLE "account_invitations" ADD COLUMN "recovery" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "knowledge_articles" ADD COLUMN "author_id" text;--> statement-breakpoint
ALTER TABLE "knowledge_articles" ADD COLUMN "submitted_by" text;--> statement-breakpoint
ALTER TABLE "knowledge_articles" ADD COLUMN "expert_id" text;--> statement-breakpoint
ALTER TABLE "guidance_reviews" ADD CONSTRAINT "guidance_reviews_article_id_knowledge_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."knowledge_articles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "guidance_reviews_article_id_idx" ON "guidance_reviews" USING btree ("article_id");--> statement-breakpoint
ALTER TABLE "account_invitations" ADD CONSTRAINT "account_invitations_role_check" CHECK ("account_invitations"."role" in ('farmer', 'reviewer', 'manager', 'admin'));--> statement-breakpoint
-- Drafts and reviews already under way keep their real author and submitter.
UPDATE "knowledge_articles" k SET
	"author_id" = (SELECT e.admin_id FROM admin_audit_events e WHERE e.target_type = 'knowledge_article' AND e.target_id = k.id::text
		AND e.action IN ('create_guidance', 'update_guidance') ORDER BY e.id DESC LIMIT 1),
	"submitted_by" = (SELECT e.admin_id FROM admin_audit_events e WHERE e.target_type = 'knowledge_article' AND e.target_id = k.id::text
		AND e.action = 'submit_guidance_for_review' ORDER BY e.id DESC LIMIT 1);
--> statement-breakpoint
-- Better Auth's two-factor tables. It owns these names.
ALTER TABLE "user" ADD COLUMN "twoFactorEnabled" boolean DEFAULT false;
--> statement-breakpoint
CREATE TABLE "twoFactor" (
	"id" text PRIMARY KEY NOT NULL,
	"secret" text NOT NULL,
	"backupCodes" text NOT NULL,
	"userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
	"verified" boolean DEFAULT true,
	"failedVerificationCount" integer DEFAULT 0,
	"lockedUntil" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX "twoFactor_userId_idx" ON "twoFactor" ("userId");
--> statement-breakpoint
CREATE INDEX "twoFactor_secret_idx" ON "twoFactor" ("secret");
--> statement-breakpoint
-- Sessions opened with only a password end when the second step is turned on.
-- Better Auth opens the new session after this update.
CREATE FUNCTION end_password_only_sessions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	DELETE FROM "session" WHERE "userId" = NEW.id;
	INSERT INTO activity_events(user_id, role, action) VALUES (NEW.id, coalesce(NEW.role, 'farmer'), 'second_step_on');
	RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER user_second_step_on AFTER UPDATE OF "twoFactorEnabled" ON "user"
FOR EACH ROW WHEN (NEW."twoFactorEnabled" IS TRUE AND OLD."twoFactorEnabled" IS NOT TRUE)
EXECUTE FUNCTION end_password_only_sessions();
