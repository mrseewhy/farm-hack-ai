CREATE TABLE "guest_refusals" (
	"day" date NOT NULL,
	"reason" text NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "guest_refusals_day_reason_pk" PRIMARY KEY("day","reason")
);
--> statement-breakpoint
CREATE TABLE "guest_slots" (
	"id" serial PRIMARY KEY NOT NULL,
	"network_key" text NOT NULL,
	"message_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guest_slots_message_id_unique" UNIQUE("message_id")
);
--> statement-breakpoint
ALTER TABLE "guest_slots" ADD CONSTRAINT "guest_slots_message_id_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "guest_slots_created_at_idx" ON "guest_slots" USING btree ("created_at");--> statement-breakpoint
CREATE OR REPLACE FUNCTION record_account_activity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  actor text;
  event_code text;
  object_id integer;
  event_at timestamptz := now();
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
      -- Cleanup removes expired sign-ins later. Record when they really ended.
      event_at := least(now(), OLD."expiresAt");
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
    INSERT INTO activity_events(user_id, role, action, target_id, created_at)
    SELECT id, coalesce(role,'farmer'), event_code, object_id, event_at FROM "user" WHERE id = actor;
  END IF;
  RETURN NULL;
END $$;
