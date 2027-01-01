CREATE TABLE "deletion_log" (
	"kind" text NOT NULL,
	"target" text NOT NULL,
	"deleted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deletion_log_kind_target_pk" PRIMARY KEY("kind","target"),
	CONSTRAINT "deletion_log_kind_check" CHECK ("deletion_log"."kind" in ('chat', 'account', 'enquiry'))
);
