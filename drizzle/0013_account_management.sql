ALTER TABLE "activity_events" ADD COLUMN "subject_id" text;
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "banned" boolean NOT NULL DEFAULT false;
--> statement-breakpoint
-- Serialize sign-in with bans and revocations, even on an older deployment.
CREATE FUNCTION require_active_account() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM "user" WHERE id = NEW."userId" AND banned IS FALSE FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account unavailable'; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER require_active_account BEFORE INSERT ON "session"
FOR EACH ROW EXECUTE FUNCTION require_active_account();
