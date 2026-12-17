CREATE TABLE "assessment_usage" (
	"message_id" integer PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lease_until" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "assessment_usage_user_time_idx" ON "assessment_usage" USING btree ("user_id","created_at");
--> statement-breakpoint
-- Preserve recent successful assessments across the rollout of the ledger.
INSERT INTO assessment_usage (message_id, user_id, created_at)
SELECT a.message_id, c.user_id, a.created_at AT TIME ZONE 'UTC'
FROM assessments a JOIN conversations c ON c.id = a.conversation_id
WHERE a.created_at >= (now() AT TIME ZONE 'UTC') - interval '24 hours';
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "signupPolicyVersion" text;
--> statement-breakpoint
CREATE FUNCTION record_signup_consent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO user_consents (user_id, consent_key, policy_version, source)
  VALUES (NEW.id, 'data_processing', NEW."signupPolicyVersion", 'signup');
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER record_signup_consent AFTER INSERT ON "user"
FOR EACH ROW WHEN (NEW."signupPolicyVersion" IS NOT NULL)
EXECUTE FUNCTION record_signup_consent();
