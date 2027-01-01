import {
  date,
  pgTable,
  serial,
  text,
  timestamp,
  uuid,
  integer,
  jsonb,
  primaryKey,
  boolean,
  index,
  uniqueIndex,
  check,
} from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";
import type { AnswerDetails } from "@/lib/answer-basis";

/**
 * Conversations table
 * Owned by the user who created it. References Better Auth's users table
 * by user_id (no FK constraint here to avoid conflicts with auth schema).
 */
export const conversations = pgTable("conversations", {
  id: serial("id").primaryKey(),
  // For links and browsers. The number above never leaves the server.
  publicId: uuid("public_id").defaultRandom().notNull().unique(),
  userId: text("user_id").notNull(),
  title: text("title").notNull().default("New conversation"),
  // The latest crop chosen in this chat. Each message keeps its own.
  crop: text("crop").notNull().default("plant"),
  language: text("language").notNull().default("English"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  // The order of a farmer's chat list, so each page is read straight from the index.
  index("conversations_history_idx").on(table.userId, table.updatedAt.desc().nullsFirst(), table.publicId.desc().nullsFirst()),
  index("conversations_updated_at_idx").on(table.updatedAt),
]);

/**
 * Messages table
 * Belongs to a conversation. Role is user or assistant.
 */
export const messages = pgTable("messages", {
  id: serial("id").primaryKey(),
  // For links and browsers. The number above never leaves the server.
  publicId: uuid("public_id").defaultRandom().notNull().unique(),
  conversationId: integer("conversation_id")
    .notNull()
    .references(() => conversations.id, { onDelete: "cascade" }),
  role: text("role").notNull(), // "user" | "assistant"
  content: text("content").notNull(),
  // The crop this turn is about ("plant" when unspecified). Kept per message so
  // changing crop cannot alter a saved question, its retry or its context.
  crop: text("crop").notNull().default("plant"),
  language: text("language").notNull().default("English"),
  status: text("status").notNull().default("pending"), // "pending" | "sent" | "failed"
  // Times this question was sent to the AI, by anyone. Never reset, so the
  // farmer's own retries and the worker share one limit.
  aiAttempts: integer("ai_attempts").notNull().default(0),
  // Chosen by the browser for one press of Send, so sending it again after a
  // lost reply finds this question instead of saving a second one.
  submissionId: uuid("submission_id").unique(),
  // A photo was promised and has not arrived. The AI is not asked until it does.
  awaitingPhoto: boolean("awaiting_photo").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("messages_conversation_id_idx").on(table.conversationId),
  index("messages_created_at_idx").on(table.createdAt),
]);

/**
 * Message images table
 * Stores Cloudinary metadata for photos attached to assistant/user messages.
 */
export const messageImages = pgTable("message_images", {
  id: serial("id").primaryKey(),
  // For links and browsers. The number above never leaves the server.
  publicId: uuid("public_id").defaultRandom().notNull().unique(),
  messageId: integer("message_id")
    .notNull()
    .references(() => messages.id, { onDelete: "cascade" }),
  cloudinaryPublicId: text("cloudinary_public_id").notNull(),
  // The open address of a photo stored before photos were private, else null.
  secureUrl: text("secure_url"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("message_images_message_id_idx").on(table.messageId),
]);

/**
 * Assessments table
 * Stores structured AI assessment results for a message.
 */
export const assessments = pgTable("assessments", {
  id: serial("id").primaryKey(),
  conversationId: integer("conversation_id")
    .notNull()
    .references(() => conversations.id, { onDelete: "cascade" }),
  messageId: integer("message_id")
    .notNull()
    .references(() => messages.id, { onDelete: "cascade" }),
  // The assistant reply that this assessment produced. Stored explicitly so
  // retries and history reloads never have to guess which reply belongs to
  // which farmer message (previously inferred from array position, which broke
  // after deletes or concurrent turns).
  assistantMessageId: integer("assistant_message_id").references(
    () => messages.id,
    { onDelete: "set null" }
  ),
  structuredResult: text("structured_result").notNull(), // JSON string
  model: text("model").notNull(),
  // The conditions behind the answer. Null for answers saved before this existed.
  details: jsonb("details").$type<AnswerDetails>(),
  // The farmer said the problem is spreading. False for answers before this existed.
  spreading: boolean("spreading").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("assessments_conversation_id_idx").on(table.conversationId),
  index("assessments_assistant_message_id_idx").on(table.assistantMessageId),
  // One assessment per message. This makes the runAssessment idempotency check
  // atomic under concurrent submissions instead of a check-then-insert race.
  uniqueIndex("assessments_message_id_unique").on(table.messageId),
]);

/**
 * Admin audit events table
 * Logs admin access to individual farmer reports and other sensitive actions.
 * adminId references the Better Auth user id (stored as text, no FK constraint
 * to avoid conflicts with the auth schema).
 */
export const adminAuditEvents = pgTable("admin_audit_events", {
  id: serial("id").primaryKey(),
  adminId: text("admin_id").notNull(),
  action: text("action").notNull(), // e.g. "view_report", "publish_guidance"
  targetType: text("target_type").notNull(), // e.g. "conversation", "guidance"
  targetId: text("target_id").notNull(),
  // Optional structured context. Never store farmer text or model output here;
  // this is for IDs, decisions, and reviewer notes that already belong to the
  // audit record itself.
  metadata: text("metadata"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

/**
 * AI telemetry events table
 * One row per model assessment attempt, used to monitor provider health and
 * safety behaviour in production. Deliberately metadata-only: it stores no
 * farmer text, prompts, model output, or image URLs.
 *
 * conversation_id is nullable and set to null when a conversation is deleted,
 * so operational metrics survive data deletion.
 */
export const aiEvents = pgTable("ai_events", {
  id: serial("id").primaryKey(),
  conversationId: integer("conversation_id").references(
    () => conversations.id,
    { onDelete: "set null" }
  ),
  eventType: text("event_type").notNull().default("assessment"),
  promptVersion: text("prompt_version").notNull(),
  modelRequested: text("model_requested").notNull(),
  modelUsed: text("model_used"),
  fallbackUsed: boolean("fallback_used").notNull().default(false),
  fallbackAttempts: integer("fallback_attempts").notNull().default(1),
  latencyMs: integer("latency_ms").notNull().default(0),
  safetyFlagCount: integer("safety_flag_count").notNull().default(0),
  imageTotal: integer("image_total").notNull().default(0),
  imageFailed: integer("image_failed").notNull().default(0),
  validationOutcome: text("validation_outcome").notNull().default("valid"),
  outcome: text("outcome").notNull().default("ok"),
  // Why an attempt failed, so quota spikes can be separated from timeouts,
  // provider outages, and malformed model output. "none" for successful runs.
  failureKind: text("failure_kind").notNull().default("none"),
  // Provider-reported token usage. Cost is an estimate at configured rates.
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  estimatedCostMicroUsd: integer("estimated_cost_micro_usd").notNull().default(0),
  // The question this attempt was for (question_metrics). Null before this existed.
  caseId: uuid("case_id"),
  // Calls we stopped waiting for. Google may still charge for them, but never
  // tells us how much, so they are counted instead of priced.
  unreportedCalls: integer("unreported_calls").notNull().default(0),
  // Image optimization telemetry: original bytes fetched from Cloudinary,
  // bytes actually sent to the model, and how many images were downscaled.
  imageBytesOriginal: integer("image_bytes_original").notNull().default(0),
  imageBytesSent: integer("image_bytes_sent").notNull().default(0),
  imageOptimized: integer("image_optimized").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("ai_events_created_at_idx").on(table.createdAt),
  index("ai_events_outcome_idx").on(table.outcome),
  index("ai_events_failure_kind_idx").on(table.failureKind),
]);

/**
 * One row for each question, kept after the chat is deleted so that totals stay
 * right. No text, name or account: when the chat goes, the link to it goes too.
 * Every attempt, retry and cost for the question shares its `id`.
 */
export const questionMetrics = pgTable("question_metrics", {
  id: uuid("id").defaultRandom().primaryKey(),
  messageId: integer("message_id").unique().references(() => messages.id, { onDelete: "set null" }),
  channel: text("channel").notNull(), // guest | account
  language: text("language").notNull(),
  // The first question this person asked.
  first: boolean("first").notNull(),
  askedAt: timestamp("asked_at", { withTimezone: true }).defaultNow().notNull(),
  // Nothing was missing, such as a photo, and the question could be answered.
  readyAt: timestamp("ready_at", { withTimezone: true }),
  // The start of the latest attempt, and when an answer was saved.
  startedAt: timestamp("started_at", { withTimezone: true }),
  answeredAt: timestamp("answered_at", { withTimezone: true }),
  // From pressing Send to the answer on screen, measured by the browser. Null
  // when nobody was still looking at the page.
  visibleMs: integer("visible_ms"),
  // On a person's first question only: when they asked another, and when they
  // first asked one at least a day later.
  nextAt: timestamp("next_at", { withTimezone: true }),
  returnedAt: timestamp("returned_at", { withTimezone: true }),
  // Copies of the person's choices, so that totals outlive the chat. Null means
  // they did not say, which is counted and never read as good news.
  helpful: text("helpful"),
  action: text("action"),
  change: text("change"),
  visit: text("visit"),
}, (table) => [
  index("question_metrics_asked_idx").on(table.askedAt),
]);

/**
 * What the service really cost, from bills and timesheets, in naira. Model costs
 * in ai_events are estimates in dollars and are never added to these.
 */
export const serviceCosts = pgTable("service_costs", {
  id: serial("id").primaryKey(),
  day: date("day").notNull(),
  kind: text("kind").notNull(), // see COST_KINDS in lib/results.ts
  naira: integer("naira").notNull(),
  // Staff time, when this is for reviewing or answering.
  minutes: integer("minutes"),
  note: text("note").notNull().default(""),
  addedBy: text("added_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("service_costs_day_idx").on(table.day),
  check("service_costs_amount_check", sql`${table.naira} >= 0 and (${table.minutes} is null or ${table.minutes} >= 0)`),
]);

/** How often the public WhatsApp link was opened each day. A tap is not a conversation. */
export const linkTaps = pgTable("link_taps", {
  day: date("day").notNull(),
  link: text("link").notNull(), // whatsapp
  count: integer("count").notNull(),
}, (table) => [primaryKey({ columns: [table.day, table.link] })]);

/**
 * A crop question a person answered on WhatsApp, written down by staff when it
 * ends. No number, name, message or photo. The link to a web answer is set only
 * when the grower gave their chat reference and confirmed it is theirs.
 */
export const staffedAnswers = pgTable("staffed_answers", {
  id: serial("id").primaryKey(),
  day: date("day").notNull(),
  language: text("language").notNull(),
  result: text("result").notNull(), // see STAFFED_RESULTS in lib/results.ts
  minutes: integer("minutes").notNull(),
  conversationId: integer("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
  addedBy: text("added_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("staffed_answers_day_idx").on(table.day),
  check("staffed_answers_minutes_check", sql`${table.minutes} between 0 and 1440`),
]);

/** The latest run of each scheduled job. A late one means the schedule is being missed. */
export const scheduledRuns = pgTable("scheduled_runs", {
  job: text("job").primaryKey(), // retry | retention | health
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  ok: boolean("ok"),
});

/** Who gets service alerts, and who gets one that nobody has taken. */
export const serviceOperators = pgTable("service_operators", {
  duty: text("duty").primaryKey(), // operator | backup
  userId: text("user_id").notNull(),
  setBy: text("set_by").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  check("service_operators_duty_check", sql`${table.duty} in ('operator', 'backup')`),
]);

// One row for each guest question in the last 24 hours. network_key is a keyed
// code made from the address, which is never stored. It only limits how many
// questions a connection may ask: a chat opens with the browser's own receipt.
// Deleting a chat leaves its row, so it does not give another question.
export const guestSlots = pgTable("guest_slots", {
  id: serial("id").primaryKey(),
  networkKey: text("network_key").notNull(),
  messageId: integer("message_id").unique().references(() => messages.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("guest_slots_created_at_idx").on(table.createdAt),
]);

// How often guests were turned away each day, and why. Counts only.
export const guestRefusals = pgTable("guest_refusals", {
  day: date("day").notNull(),
  reason: text("reason").notNull(), // used | network | full
  count: integer("count").notNull(),
}, (table) => [primaryKey({ columns: [table.day, table.reason] })]);

export const assessmentUsage = pgTable("assessment_usage", {
  // Intentionally independent of chat deletion. Retain only the rolling window.
  messageId: integer("message_id").primaryKey(),
  userId: text("user_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  attemptedAt: timestamp("attempted_at", { withTimezone: true }),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
}, (table) => [
  index("assessment_usage_user_time_idx").on(table.userId, table.createdAt),
]);

/**
 * Retry-later queue for assessments whose provider chain failed.
 *
 * A queued job is claimed by the protected cron worker with
 * `FOR UPDATE SKIP LOCKED`, which makes concurrent workers safe. The unique
 * message_id index prevents duplicate active jobs for the same message.
 */
export const assessmentJobs = pgTable("assessment_jobs", {
  id: serial("id").primaryKey(),
  conversationId: integer("conversation_id")
    .notNull()
    .references(() => conversations.id, { onDelete: "cascade" }),
  messageId: integer("message_id")
    .notNull()
    .references(() => messages.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull(),
  language: text("language").notNull().default("English"),
  status: text("status").notNull().default("queued"), // queued | running | succeeded | dead
  attempts: integer("attempts").notNull().default(0),
  maxAttempts: integer("max_attempts").notNull().default(5),
  availableAt: timestamp("available_at").defaultNow().notNull(),
  lastError: text("last_error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
}, (table) => [
  uniqueIndex("assessment_jobs_message_id_unique").on(table.messageId),
  index("assessment_jobs_status_available_idx").on(
    table.status,
    table.availableAt
  ),
]);

/**
 * People staff have invited who have not joined yet. The row is deleted when
 * they join or staff cancel, so a used link matches nothing. The id becomes the
 * account id. Only hashes of the link and code are kept. A recovery row resets
 * the sign-in of the existing account with that id, and never creates one.
 */
export const accountInvitations = pgTable("account_invitations", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  role: text("role").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  codeHash: text("code_hash").notNull(),
  attempts: integer("attempts").notNull().default(0),
  invitedBy: text("invited_by").notNull(),
  recovery: boolean("recovery").notNull().default(false),
  sentAt: timestamp("sent_at", { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, (table) => [
  check("account_invitations_role_check", sql`${table.role} in ('farmer', 'reviewer', 'manager', 'admin')`),
]);

/**
 * Consent records: which policy version a person accepted and when, and their
 * optional choices (see `lib/consent.ts`). A new decision adds a row. Stopping
 * only fills in `revoked_at`. No rows means the history is unknown.
 */
export const userConsents = pgTable("user_consents", {
  id: serial("id").primaryKey(),
  userId: text("user_id").notNull(),
  consentKey: text("consent_key").notNull().default("data_processing"),
  policyVersion: text("policy_version").notNull(),
  source: text("source").notNull().default("signup"),
  grantedAt: timestamp("granted_at").defaultNow().notNull(),
  revokedAt: timestamp("revoked_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("user_consents_user_id_idx").on(table.userId),
  index("user_consents_key_idx").on(table.consentKey),
]);

/**
 * Human safety review of an AI assessment. This is the human-in-the-loop
 * counterpart to the deterministic safety filter: medium/high uncertainty
 * assessments can be marked reviewed, followed up, or unsafe.
 */
export const safetyReviews = pgTable("safety_reviews", {
  id: serial("id").primaryKey(),
  // For links and browsers. The number above never leaves the server.
  publicId: uuid("public_id").defaultRandom().notNull().unique(),
  assessmentId: integer("assessment_id")
    .notNull()
    .references(() => assessments.id, { onDelete: "cascade" }),
  adminId: text("admin_id").notNull(),
  decision: text("decision").notNull(), // approved | needs_follow_up | unsafe | reinstate_requested
  notes: text("notes").notNull(), // staff only
  // Shown to the farmer in place of advice this decision withdrew.
  correction: text("correction"),
  // The newest report staff had been shown. A later one reopens the case.
  seenReportId: integer("seen_report_id").notNull().default(0),
  // When the farmer's chat first showed this withdrawal, and when they confirmed
  // reading it. The only columns that change after a decision is saved.
  shownAt: timestamp("shown_at"),
  acknowledgedAt: timestamp("acknowledged_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("safety_reviews_assessment_id_idx").on(table.assessmentId),
  index("safety_reviews_created_at_idx").on(table.createdAt),
  check("safety_reviews_correction_check", sql`${table.correction} is null or ${table.decision} = 'unsafe'`),
]);

/**
 * Growers' concerns about one answer. "report" is the report action and
 * "feedback" is a "did not help" reply. Repeats of either keep the first.
 */
export const answerReports = pgTable("answer_reports", {
  id: serial("id").primaryKey(),
  assessmentId: integer("assessment_id").notNull()
    .references(() => assessments.id, { onDelete: "cascade" }),
  source: text("source").notNull(), // report | feedback | check
  reason: text("reason"), // harmful | worse | wrong | unclear, or null when not given
  details: text("details").notNull().default(""),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("answer_reports_assessment_source_unique").on(table.assessmentId, table.source),
]);

/**
 * Who reviews a case, and who takes over once it is overdue. Like admin_id
 * elsewhere, these are account ids without a foreign key. A person who has left
 * or been suspended is ignored when cases are read.
 */
export const reviewAssignments = pgTable("review_assignments", {
  assessmentId: integer("assessment_id").primaryKey()
    .references(() => assessments.id, { onDelete: "cascade" }),
  assigneeId: text("assignee_id"),
  backupId: text("backup_id"),
  assignedBy: text("assigned_by").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

/**
 * A farmer's permission to be phoned or messaged about one answer. The number
 * is deleted when they withdraw permission or staff close the case. It is never
 * sent to the AI or written to the audit log.
 */
export const contactPermissions = pgTable("contact_permissions", {
  assessmentId: integer("assessment_id").primaryKey()
    .references(() => assessments.id, { onDelete: "cascade" }),
  method: text("method").notNull(), // call | whatsapp
  contact: text("contact"),
  agreedAt: timestamp("agreed_at").defaultNow().notNull(),
  endedAt: timestamp("ended_at"),
}, (table) => [
  check("contact_permissions_ended_check", sql`(${table.contact} is null) = (${table.endedAt} is not null)`),
]);

/**
 * What staff did after a decision: contact attempts, the visit decision and the
 * next check. Append-only. An entry without a next check closes the case.
 */
export const caseUpdates = pgTable("case_updates", {
  id: serial("id").primaryKey(),
  assessmentId: integer("assessment_id").notNull()
    .references(() => assessments.id, { onDelete: "cascade" }),
  adminId: text("admin_id").notNull(),
  // The newest decision at the time. A later withdrawal reopens the case.
  seenReviewId: integer("seen_review_id").notNull(),
  contact: text("contact").notNull(), // none | reached | failed
  visit: text("visit").notNull(), // undecided | not_needed | planned | done
  nextCheck: date("next_check"),
  note: text("note").notNull(), // staff only
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("case_updates_assessment_id_idx").on(table.assessmentId),
  check("case_updates_closed_check", sql`${table.nextCheck} is not null or ${table.visit} in ('not_needed', 'done')`),
]);

/**
 * Times staff stopped new AI answers. At most one is open. The reason and the
 * note about what was fixed are for staff only.
 */
export const answerPauses = pgTable("answer_pauses", {
  id: serial("id").primaryKey(),
  reason: text("reason").notNull(),
  pausedBy: text("paused_by").notNull(),
  pausedAt: timestamp("paused_at", { withTimezone: true }).defaultNow().notNull(),
  resumedBy: text("resumed_by"),
  resumedAt: timestamp("resumed_at", { withTimezone: true }),
  resumeNote: text("resume_note"),
}, (table) => [
  uniqueIndex("answer_pauses_one_open").on(sql`(${table.resumedAt} is null)`).where(sql`${table.resumedAt} is null`),
  check("answer_pauses_resumed_check", sql`(${table.resumedAt} is null) = (${table.resumedBy} is null)
    and (${table.resumedAt} is null) = (${table.resumeNote} is null)`),
]);

/**
 * Server error tracking captured by Next's `onRequestError` instrumentation.
 * Stores a bounded message and a stack hash, never a full stack or request
 * body, so it can support alerting without becoming a second copy of user data.
 */
export const errorEvents = pgTable("error_events", {
  id: serial("id").primaryKey(),
  source: text("source").notNull().default("server"),
  route: text("route").notNull().default("unknown"),
  method: text("method").notNull().default("unknown"),
  routePath: text("route_path"),
  errorName: text("error_name"),
  message: text("message").notNull(),
  digest: text("digest"),
  stackHash: text("stack_hash"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("error_events_created_at_idx").on(table.createdAt),
]);

/**
 * Service alerts. A problem has one open row from when it is first seen until a
 * check no longer finds it. It is sent again each day, or at the next hourly
 * check if it could not be delivered. See lib/service-alerts.ts.
 */
export const operationalAlerts = pgTable("operational_alerts", {
  id: serial("id").primaryKey(),
  alertKey: text("alert_key").notNull(),
  severity: text("severity").notNull(), // warning | critical
  metric: text("metric").notNull(),
  value: text("value").notNull(),
  threshold: text("threshold").notNull(),
  windowMinutes: integer("window_minutes").notNull().default(60),
  delivered: boolean("delivered").notNull().default(false),
  deliveryError: text("delivery_error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  // False for alerts from before this was tracked.
  open: boolean("open").notNull().default(false),
  message: text("message").notNull().default(""),
  sendAt: timestamp("send_at", { withTimezone: true }).defaultNow().notNull(),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  takenBy: text("taken_by"),
  takenAt: timestamp("taken_at", { withTimezone: true }),
  // When the backup was told that nobody had taken it.
  escalatedAt: timestamp("escalated_at", { withTimezone: true }),
  closedAt: timestamp("closed_at", { withTimezone: true }),
}, (table) => [
  uniqueIndex("operational_alerts_one_open").on(table.alertKey).where(sql`${table.open}`),
  index("operational_alerts_key_created_idx").on(
    table.alertKey,
    table.createdAt
  ),
]);

/**
 * Audit trail for scheduled retention runs. Records aggregate counts only.
 */
export const retentionRuns = pgTable("retention_runs", {
  id: serial("id").primaryKey(),
  status: text("status").notNull().default("running"), // running | succeeded | incomplete | failed
  // Old chats and photo files still there when the run ended.
  chatsWaiting: integer("chats_waiting").notNull().default(0),
  photosWaiting: integer("photos_waiting").notNull().default(0),
  conversationsDeleted: integer("conversations_deleted").notNull().default(0),
  imagesDeleted: integer("images_deleted").notNull().default(0),
  telemetryDeleted: integer("telemetry_deleted").notNull().default(0),
  errorsDeleted: integer("errors_deleted").notNull().default(0),
  finishedAt: timestamp("finished_at"),
  error: text("error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("retention_runs_created_at_idx").on(table.createdAt),
]);

/**
 * Photo files still to be deleted from storage. The trigger in migration 0030
 * adds one whenever a message_images row is deleted, by any route. See
 * lib/data/photo-deletion.ts.
 */
export const photoDeletions = pgTable("photo_deletions", {
  publicId: text("public_id").primaryKey(),
  attempts: integer("attempts").notNull().default(0),
  nextTryAt: timestamp("next_try_at", { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("photo_deletions_next_try_idx").on(table.nextTryAt),
]);

/**
 * Deletions people asked for, so they can be repeated if a backup is restored
 * (scripts/reapply-deletions.mjs). Row numbers and account ids only. Kept for
 * 35 days, which is longer than any backup may be kept.
 */
export const deletionLog = pgTable("deletion_log", {
  kind: text("kind").notNull(), // chat | account | enquiry
  target: text("target").notNull(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  primaryKey({ columns: [table.kind, table.target] }),
  check("deletion_log_kind_check", sql`${table.kind} in ('chat', 'account', 'enquiry')`),
]);

/**
 * Relations for query building
 */
export const conversationsRelations = relations(conversations, ({ many }) => ({
  messages: many(messages),
  assessments: many(assessments),
}));

export const messagesRelations = relations(messages, ({ one, many }) => ({
  conversation: one(conversations, {
    fields: [messages.conversationId],
    references: [conversations.id],
  }),
  images: many(messageImages),
  assessment: one(assessments, {
    fields: [messages.id],
    references: [assessments.messageId],
  }),
}));

export const messageImagesRelations = relations(messageImages, ({ one }) => ({
  message: one(messages, {
    fields: [messageImages.messageId],
    references: [messages.id],
  }),
}));

export const assessmentsRelations = relations(assessments, ({ one }) => ({
  conversation: one(conversations, {
    fields: [assessments.conversationId],
    references: [conversations.id],
  }),
  message: one(messages, {
    fields: [assessments.messageId],
    references: [messages.id],
  }),
}));

/**
 * Knowledge articles table
 * Curated crop guidance for tomato problems, used as retrieval context for the
 * AI assessment pipeline. Status flow: draft → in_review → published.
 *
 * Provenance is the critical trust field. It is deliberately NOT tied to
 * publication status: an administrator publishing an article does NOT imply
 * agricultural expert approval.
 *   source_backed   paraphrased or quoted from a cited, publicly available
 *                   source (see the source_* columns)
 *   expert_reviewed content an appropriately qualified human expert actually
 *                   reviewed (see reviewer / reviewed_at)
 * The distinction is enforced by `lib/guidance.ts` and surfaced to the model in
 * the prompt, so source-backed guidance is never described as expert-reviewed.
 */
/**
 * Curated guidance. Each row is one saved revision and its text never changes:
 * see `lib/data/guidance-revisions.ts`.
 */
export const knowledgeArticles = pgTable("knowledge_articles", {
  id: serial("id").primaryKey(),
  crop: text("crop").notNull().default("tomato"),
  problem: text("problem").notNull(), // e.g. "Early blight", "Bacterial wilt"
  signs: text("signs").notNull(), // observable signs
  distinguishingQuestions: text("distinguishing_questions").notNull(), // questions to ask farmer
  approvedActions: text("approved_actions").notNull(), // safe actions from the source or expert
  status: text("status").notNull().default("draft"), // draft | in_review | published | superseded | retired
  version: text("version").notNull().default("1.0"), // version of the imported source collection
  revision: integer("revision").notNull().default(1), // 1, 2, 3… for each crop and problem
  provenance: text("provenance").notNull().default("source_backed"), // source_backed | expert_reviewed
  reviewer: text("reviewer"), // name of agricultural expert who reviewed (expert_reviewed only)
  reviewedAt: timestamp("reviewed_at"), // when an expert reviewed it
  sourcePublisher: text("source_publisher"), // e.g. "University of California Statewide IPM Program"
  sourceTitle: text("source_title"), // e.g. "Early Blight — UC IPM Pest Management Guidelines: Tomato"
  sourceUrl: text("source_url"), // canonical URL
  sourceAccessedAt: timestamp("source_accessed_at"), // when the source was retrieved/paraphrased
  sourceLicense: text("source_license"), // usage/attribution terms for the source
  // Who wrote and submitted this revision, so that someone else must publish it.
  authorId: text("author_id"),
  submittedBy: text("submitted_by"),
  expertId: text("expert_id"), // the person asked to check this exact revision
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("knowledge_articles_revision_unique").on(table.crop, sql`lower(${table.problem})`, table.revision),
  uniqueIndex("knowledge_articles_one_published").on(table.crop, sql`lower(${table.problem})`)
    .where(sql`${table.status} = 'published'`),
  uniqueIndex("knowledge_articles_one_open").on(table.crop, sql`lower(${table.problem})`)
    .where(sql`${table.status} in ('draft', 'in_review')`),
  check("knowledge_articles_status_known",
    sql`${table.status} in ('draft', 'in_review', 'published', 'superseded', 'retired')`),
]);

/**
 * The exact guidance revisions given to the AI for an answer. Revision text
 * never changes, so the article id is enough to recover what the AI was given.
 */
export const assessmentSources = pgTable("assessment_sources", {
  assessmentId: integer("assessment_id").notNull()
    .references(() => assessments.id, { onDelete: "cascade" }),
  articleId: integer("article_id").notNull()
    .references(() => knowledgeArticles.id, { onDelete: "restrict" }),
}, (table) => [
  primaryKey({ columns: [table.assessmentId, table.articleId] }),
  index("assessment_sources_article_id_idx").on(table.articleId),
]);

/**
 * An expert's own decision on one guidance revision, made from their account.
 * Saved text never changes, so article_id identifies exactly what they read.
 * The name is kept as it was, in case the account is later removed.
 */
export const guidanceReviews = pgTable("guidance_reviews", {
  id: serial("id").primaryKey(),
  articleId: integer("article_id").notNull().references(() => knowledgeArticles.id, { onDelete: "cascade" }),
  reviewerId: text("reviewer_id").notNull(),
  reviewerName: text("reviewer_name").notNull(),
  decision: text("decision").notNull(),
  notes: text("notes").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("guidance_reviews_article_id_idx").on(table.articleId),
  check("guidance_reviews_decision_check", sql`${table.decision} in ('approved', 'changes')`),
]);

export const knowledgeArticlesRelations = relations(knowledgeArticles, ({}) => ({}));

/**
 * What happened to the crop, asked some days after an answer. One for each
 * answer. It says nothing about why the crop changed. Choices: lib/follow-up.ts.
 */
export const cropChecks = pgTable("crop_checks", {
  assessmentId: integer("assessment_id").primaryKey()
    .references(() => assessments.id, { onDelete: "cascade" }),
  action: text("action").notNull(), // followed | some | other | none | unknown
  change: text("change").notNull(), // better | same | worse | unknown
  visit: text("visit").notNull(), // yes | no | unknown
  note: text("note").notNull().default(""),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  check("crop_checks_known", sql`${table.action} in ('followed', 'some', 'other', 'none', 'unknown')
    and ${table.change} in ('better', 'same', 'worse', 'unknown') and ${table.visit} in ('yes', 'no', 'unknown')`),
]);

/**
 * Immediate feedback on whether the answer was useful. `outcome` has always
 * repeated that answer, so it is not evidence of how the crop did. See
 * crop_checks for that.
 */
export const followUps = pgTable("follow_ups", {
  id: serial("id").primaryKey(),
  conversationId: integer("conversation_id")
    .notNull()
    .references(() => conversations.id, { onDelete: "cascade" }),
  messageId: integer("message_id")
    .notNull()
    .references(() => messages.id, { onDelete: "cascade" }),
  farmerObservation: text("farmer_observation").notNull(), // what the farmer observed
  outcome: text("outcome").notNull(), // helped | not_helped | unsure
  helpful: text("helpful").notNull().default("unsure"), // yes | no | unsure
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("follow_ups_conversation_id_idx").on(table.conversationId),
]);

export const followUpsRelations = relations(followUps, ({ one }) => ({
  conversation: one(conversations, {
    fields: [followUps.conversationId],
    references: [conversations.id],
  }),
  message: one(messages, {
    fields: [followUps.messageId],
    references: [messages.id],
  }),
}));

// Website enquiries are independent of crop conversations and AI processing.
export const enquiries = pgTable("enquiries", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  topic: text("topic").notNull(),
  message: text("message").notNull(),
  organisation: text("organisation"),
  area: text("area"),
  crops: text("crops"),
  groupSize: text("group_size"),
  status: text("status").notNull().default("new"),
  rateKey: text("rate_key"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  // When staff first moved it on from "new". Null for those moved before this existed.
  repliedAt: timestamp("replied_at", { withTimezone: true }),
}, table => [
  index("enquiries_received_idx").on(table.createdAt),
  index("enquiries_status_idx").on(table.status, table.createdAt),
  index("enquiries_rate_idx").on(table.rateKey, table.createdAt),
]);

/**
 * Who is following up an enquiry and what comes next. The last four columns are
 * for partners only. Deleted with the enquiry, so keep contracts elsewhere.
 */
export const enquiryPlans = pgTable("enquiry_plans", {
  enquiryId: integer("enquiry_id").primaryKey().references(() => enquiries.id, { onDelete: "cascade" }),
  ownerId: text("owner_id"),
  nextStep: text("next_step").notNull().default(""),
  nextOn: date("next_on"),
  stage: text("stage"), // see PARTNER_STAGES in lib/enquiries.ts
  cases: integer("cases"), // how many cases the partner and reviewer agreed
  paidNaira: integer("paid_naira"),
  decideOn: date("decide_on"), // when to decide about renewal
  updatedBy: text("updated_by").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  check("enquiry_plans_amounts_check", sql`coalesce(${table.cases}, 0) >= 0 and coalesce(${table.paidNaira}, 0) >= 0`),
]);

// Account history is deliberately limited to event codes and numeric object
// references. Names and emails are resolved only for an authorised admin.
export const activityEvents = pgTable("activity_events", {
  id: serial("id").primaryKey(),
  userId: text("user_id").notNull(),
  role: text("role").notNull(),
  action: text("action").notNull(),
  targetId: integer("target_id"),
  subjectId: text("subject_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [
  index("activity_person_time_idx").on(table.userId, table.createdAt, table.id),
  index("activity_time_idx").on(table.createdAt, table.id),
]);

export const tables = {
  accountInvitations,
  activityEvents,
  enquiries,
  enquiryPlans,
  conversations,
  messages,
  messageImages,
  assessments,
  adminAuditEvents,
  aiEvents,
  assessmentJobs,
  assessmentUsage,
  guestSlots,
  guestRefusals,
  userConsents,
  safetyReviews,
  errorEvents,
  operationalAlerts,
  questionMetrics,
  serviceCosts,
  linkTaps,
  staffedAnswers,
  scheduledRuns,
  serviceOperators,
  retentionRuns,
  cropChecks,
  photoDeletions,
  deletionLog,
  knowledgeArticles,
  followUps,
} as const;
