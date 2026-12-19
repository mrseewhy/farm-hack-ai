CREATE TABLE "activity_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"role" text NOT NULL,
	"action" text NOT NULL,
	"target_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "activity_person_time_idx" ON "activity_events" USING btree ("user_id","created_at","id");--> statement-breakpoint
CREATE INDEX "activity_time_idx" ON "activity_events" USING btree ("created_at","id");
--> statement-breakpoint
-- Better Auth writes via its own connection. Record successful changes as
-- part of the same transaction, without copying credentials or session IDs.
CREATE FUNCTION record_account_activity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  actor text;
  event_code text;
  object_id integer;
BEGIN
  IF TG_TABLE_NAME = 'user' THEN
    actor := NEW.id;
    IF TG_OP = 'INSERT' THEN
      event_code := 'signup';
    ELSE
      IF NEW.role IS DISTINCT FROM OLD.role THEN
        INSERT INTO activity_events(user_id, role, action)
        VALUES (actor, coalesce(NEW.role, 'farmer'), 'role_changed');
      END IF;
      IF NEW."preferredLanguage" IS DISTINCT FROM OLD."preferredLanguage" THEN
        event_code := 'language_changed';
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'session' THEN
    IF TG_OP = 'INSERT' THEN
      actor := NEW."userId";
      event_code := 'sign_in';
    ELSE
      actor := OLD."userId";
      -- Revocation and sign-out both remove a session.
      event_code := 'session_ended';
    END IF;
  ELSIF TG_TABLE_NAME = 'account' THEN
    actor := NEW."userId";
    event_code := 'password_changed';
  ELSIF TG_TABLE_NAME = 'admin_audit_events' THEN
    actor := NEW.admin_id;
    event_code := NEW.action;
    IF NEW.target_id ~ '^[0-9]{1,9}$' THEN object_id := NEW.target_id::integer; END IF;
  END IF;
  IF event_code IS NOT NULL THEN
    INSERT INTO activity_events(user_id, role, action, target_id)
    SELECT id, coalesce(role,'farmer'), event_code, object_id FROM "user" WHERE id = actor;
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER activity_user AFTER INSERT OR UPDATE OF role, "preferredLanguage" ON "user"
FOR EACH ROW EXECUTE FUNCTION record_account_activity();
--> statement-breakpoint
CREATE TRIGGER activity_session AFTER INSERT OR DELETE ON "session"
FOR EACH ROW EXECUTE FUNCTION record_account_activity();
--> statement-breakpoint
CREATE TRIGGER activity_password AFTER UPDATE OF password ON "account"
FOR EACH ROW WHEN (NEW.password IS DISTINCT FROM OLD.password)
EXECUTE FUNCTION record_account_activity();
--> statement-breakpoint
CREATE TRIGGER activity_admin AFTER INSERT ON admin_audit_events
FOR EACH ROW EXECUTE FUNCTION record_account_activity();
--> statement-breakpoint
-- Only existing, timestamped audit actions can be recovered for earlier visits.
INSERT INTO activity_events(user_id, role, action, target_id, created_at)
SELECT a.admin_id, 'admin', a.action,
  CASE WHEN a.target_id ~ '^[0-9]{1,9}$' THEN a.target_id::integer END,
  a.created_at AT TIME ZONE 'UTC'
FROM admin_audit_events a
WHERE a.created_at > (now() AT TIME ZONE 'UTC') - interval '365 days'
AND a.action IN ('create_guidance','update_guidance','submit_guidance_for_review',
  'publish_guidance','view_report','record_safety_review','enquiry_status');
