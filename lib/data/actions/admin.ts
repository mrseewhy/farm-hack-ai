"use server";

import { isReviewer, staffReady, teamReady } from "@/lib/roles";
import { enquiries } from "@/lib/data/dal/schema";
import { PARTNER_STAGES, REPLY_HOURS, statuses, type PartnerStage } from "@/lib/enquiries";
import { logDeletion } from "@/lib/data/deletion-log";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { getRequestSession } from "@/lib/request-session";
import { db } from "@/lib/data/dal";
import {
  assessments,
  assessmentSources,
  answerReports,
  adminAuditEvents,
  aiEvents,
  knowledgeArticles,
  guidanceReviews,
  conversations,
  messages,
  messageImages,
  cropChecks,
  followUps,
  safetyReviews,
  caseUpdates,
  contactPermissions,
} from "@/lib/data/dal";
import {
  desc,
  sql,
  eq,
  asc,
  and,
  inArray,
  ne,
  getTableColumns,
} from "drizzle-orm";
import { assignCase, QUEUE_VIEWS, queuePage, readCases, reviewCases, reviewerCase, reviewStaff, type QueueView } from "@/lib/data/review-cases";
import { upToAssigned } from "@/lib/data/photo-access";
import { guestUse } from "@/lib/data/guest-limit";
import { findChat } from "@/lib/data/public-chat";
import { deleteChat } from "@/lib/data/delete-chat";
import { saveReview } from "@/lib/data/safety-reviews";
import { saveCaseUpdate } from "@/lib/data/case-updates";
import { caseUpdateSchema, type CaseUpdateInput } from "@/lib/data/validation/case";
import { reviewSchema, type ReviewInput } from "@/lib/data/validation/review";
import { withdrawn } from "@/lib/review-policy";
import { z } from "zod";
import {
  guidanceForDeployment,
  GUIDANCE_STATUSES,
  normalizeProvenance,
} from "@/lib/guidance";
import {
  assignGuidanceReview, createGuidance, GuidanceConflict, publishGuidance, retireGuidance, reviewGuidance, reviseGuidance,
  submitGuidance, type Tx,
} from "@/lib/data/guidance-revisions";
import { isKnownCrop, normalizeCrop } from "@/lib/crops";

/**
 * Require a manager or administrator who has set up two-step sign-in. This
 * refuses outside reviewers, so every action here is closed to them unless it
 * calls `getCurrentMember` and limits what it returns.
 */
async function getCurrentStaff() {
  const session = await getRequestSession();
  if (!session?.user) {
    throw new Error("Not authenticated");
  }
  if (!staffReady(session.user)) {
    throw new Error("Staff access required");
  }
  return session.user;
}

/** Staff, or an outside reviewer. The caller must limit a reviewer to their own work. */
async function getCurrentMember() {
  const session = await getRequestSession();
  if (!session?.user) throw new Error("Not authenticated");
  if (!teamReady(session.user)) throw new Error("Staff access required");
  return { ...session.user, role: session.user.role!, outside: isReviewer(session.user.role) };
}

/**
 * Get the authenticated user from the session (farmer, manager or admin).
 */
async function getCurrentUser() {
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session?.user) {
    throw new Error("Not authenticated");
  }
  return session.user;
}

/**
 * Log an admin audit event.
 */
async function logAdminAuditEvent(adminId: string, input: {
  action: string;
  targetType: string;
  targetId: string;
  metadata?: Record<string, unknown>;
}) {
  const [event] = await db
    .insert(adminAuditEvents)
    .values({
      adminId,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId,
      metadata: input.metadata ? JSON.stringify(input.metadata) : null,
    })
    .returning();

  return event;
}

/**
 * Validation schema for knowledge articles.
 *
 * Provenance is required and defaults to the weaker "source_backed". The
 * source_* fields are optional at the schema level (a draft may still be being
 * filled in) but `validatePublication` refuses to publish source-backed
 * guidance without a publisher, title, and http(s) URL.
 */
const optionalText = (max: number) =>
  z.preprocess(
    (value) =>
      typeof value === "string" && value.trim() === "" ? undefined : value,
    z.string().trim().min(1).max(max).optional()
  );

const knowledgeArticleSchema = z.object({
  id: z.number().int().positive().optional(),
  crop: z.string().max(100).transform(normalizeCrop)
    .refine(isKnownCrop, "Choose a crop from the list.").default("tomato"),
  problem: z.string().trim().min(1).max(200),
  signs: z.string().trim().min(1).max(2000),
  distinguishingQuestions: z.string().trim().min(1).max(2000),
  approvedActions: z.string().trim().min(1).max(2000),
  provenance: z.enum(["source_backed", "expert_reviewed"]).default("source_backed"),
  sourcePublisher: optionalText(300),
  sourceTitle: optionalText(300),
  sourceUrl: optionalText(2000),
  sourceAccessedAt: optionalText(40),
  sourceLicense: optionalText(1000),
});

export type KnowledgeArticleInput = z.infer<typeof knowledgeArticleSchema>;

/** Parse an optional ISO-ish date string into a Date, or null. */
function parseOptionalDate(value: string | undefined): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Map validated article input onto the columns shared by create and update. */
function articleValues(validated: KnowledgeArticleInput) {
  return {
    crop: validated.crop,
    problem: validated.problem,
    signs: validated.signs,
    distinguishingQuestions: validated.distinguishingQuestions,
    approvedActions: validated.approvedActions,
    provenance: normalizeProvenance(validated.provenance),
    sourcePublisher: validated.sourcePublisher ?? null,
    sourceTitle: validated.sourceTitle ?? null,
    sourceUrl: validated.sourceUrl ?? null,
    sourceAccessedAt: parseOptionalDate(validated.sourceAccessedAt),
    sourceLicense: validated.sourceLicense ?? null,
  };
}

/**
 * List every guidance revision, by crop and problem, newest revision first.
 */
export async function getKnowledgeArticles() {
  const staff = await getCurrentStaff();

  const articles = await db
    .select()
    .from(knowledgeArticles)
    .orderBy(asc(knowledgeArticles.crop), asc(sql`lower(${knowledgeArticles.problem})`), desc(knowledgeArticles.revision));

  // Reading the article list is not sensitive enough to audit on every load;
  // auditing every page view drowns out real access events.
  const people = new Map((await reviewStaff()).map(({ id, name }) => [id, name]));
  const reviews = await db.selectDistinctOn([guidanceReviews.articleId]).from(guidanceReviews)
    .orderBy(guidanceReviews.articleId, desc(guidanceReviews.id));
  return articles.map(({ authorId, submittedBy, ...article }) => ({
    ...article,
    /** Whoever wrote or submitted a revision cannot publish it. */
    mine: authorId === staff.id || submittedBy === staff.id,
    expert: article.expertId ? people.get(article.expertId) ?? "Former team member" : null,
    review: reviews.find((review) => review.articleId === article.id && review.reviewerId === article.expertId) ?? null,
    status: z.enum(GUIDANCE_STATUSES).parse(article.status),
    provenance: knowledgeArticleSchema.shape.provenance.parse(article.provenance),
  }));
}

/**
 * Get a single knowledge article by ID.
 */
export async function getKnowledgeArticle(id: number) {
  await getCurrentStaff();

  const [article] = await db
    .select()
    .from(knowledgeArticles)
    .where(eq(knowledgeArticles.id, id))
    .limit(1);

  if (!article) {
    return null;
  }

  return article;
}

/**
 * Expected refusals are returned, not thrown: Next.js hides thrown messages in
 * production, and an editor must learn that someone else changed the article.
 */
export type GuidanceResult = { error?: string };

async function changeGuidance(run: (tx: Tx, actor: string) => Promise<unknown>): Promise<GuidanceResult> {
  const staff = await getCurrentStaff();
  let result: GuidanceResult = {};
  try {
    await db.transaction((tx) => run(tx, staff.id));
  } catch (error) {
    if (!(error instanceof GuidanceConflict)) throw error;
    result = { error: error.message };
  }
  // Also after a refusal, so the library behind the form shows what changed.
  revalidatePath("/admin/guidance");
  return result;
}

const idSchema = z.number().int().positive();

function checkArticle(input: KnowledgeArticleInput) {
  const parsed = knowledgeArticleSchema.safeParse(input);
  return parsed.success ? { values: articleValues(parsed.data) }
    : { error: "Please fill in the crop, problem, signs, questions and actions, then try again." };
}

/** Create the first revision for a crop and problem, as a draft. */
export async function createKnowledgeArticle(input: KnowledgeArticleInput): Promise<GuidanceResult> {
  const { values, error } = checkArticle(input);
  if (!values) return { error };
  return changeGuidance((tx, actor) => createGuidance(tx, actor, values));
}

/** Save an edit of revision `id` as the next revision, in draft. */
export async function updateKnowledgeArticle(id: number, input: KnowledgeArticleInput): Promise<GuidanceResult> {
  const { values, error } = checkArticle(input);
  if (!values) return { error };
  return changeGuidance((tx, actor) => reviseGuidance(tx, actor, idSchema.parse(id), values));
}

/** Move a draft into review. Publishing is only allowed from this state. */
export async function setKnowledgeArticleInReview(id: number): Promise<GuidanceResult> {
  return changeGuidance((tx, actor) => submitGuidance(tx, actor, idSchema.parse(id)));
}

/**
 * Publish a reviewed revision in place of `replacesId`, the published revision
 * it was compared with. The author and submitter are refused, and expert
 * review comes only from the expert's own account.
 */
export async function publishKnowledgeArticle(id: number, replacesId: number | null): Promise<GuidanceResult> {
  return changeGuidance((tx, actor) => publishGuidance(tx, actor, idSchema.parse(id), idSchema.nullable().parse(replacesId)));
}

/** People who can be asked to check guidance as an expert. */
export async function getGuidanceExperts() {
  await getCurrentStaff();
  return reviewStaff();
}

export async function askGuidanceExpert(id: number, expertId: string): Promise<GuidanceResult> {
  return changeGuidance((tx, actor) => assignGuidanceReview(tx, actor, idSchema.parse(id), z.string().min(1).max(200).parse(expertId)));
}

/** The revisions this person was asked to check, and nothing else from the library. */
export async function getGuidanceToCheck() {
  const member = await getCurrentMember();
  const rows = await db.select().from(knowledgeArticles)
    .where(and(eq(knowledgeArticles.expertId, member.id), eq(knowledgeArticles.status, "in_review")))
    .orderBy(asc(knowledgeArticles.id));
  if (!rows.length) return [];
  const reviews = await db.select().from(guidanceReviews)
    .where(and(eq(guidanceReviews.reviewerId, member.id), inArray(guidanceReviews.articleId, rows.map(({ id }) => id))))
    .orderBy(desc(guidanceReviews.id));
  return rows.map(({ id, crop, problem, revision, signs, distinguishingQuestions, approvedActions }) => ({
    id, crop, problem, revision, signs, distinguishingQuestions, approvedActions,
    decision: reviews.find((review) => review.articleId === id)?.decision ?? null,
  }));
}

const guidanceReviewSchema = z.object({
  id: idSchema, decision: z.enum(["approved", "changes"]), notes: z.string().trim().min(3).max(2000),
});

/** Record this person's own decision on a revision they were asked to check. */
export async function recordGuidanceReview(input: z.infer<typeof guidanceReviewSchema>): Promise<GuidanceResult> {
  const member = await getCurrentMember();
  const parsed = guidanceReviewSchema.safeParse(input);
  if (!parsed.success) return { error: "Choose a decision and say what you checked." };
  const { id, decision, notes } = parsed.data;
  try {
    await db.transaction((tx) => reviewGuidance(tx, member, id, decision, notes));
  } catch (error) {
    if (!(error instanceof GuidanceConflict)) throw error;
    return { error: error.message };
  }
  return {};
}

/** Withdraw published guidance or discard a draft, with no replacement. */
export async function retireKnowledgeArticle(id: number): Promise<GuidanceResult> {
  return changeGuidance((tx, actor) => retireGuidance(tx, actor, idSchema.parse(id)));
}

/**
 * Get published knowledge articles for a crop (used by AI assessment context).
 * This does NOT require admin auth - used by the chat AI pipeline.
 */
export async function getPublishedGuidance(crop: string = "tomato") {
  // Exported as a server action, so it must not be callable anonymously.
  await getCurrentUser();

  const articles = await db
    .select()
    .from(knowledgeArticles)
    .where(eq(knowledgeArticles.status, "published"))
    .orderBy(asc(knowledgeArticles.problem));

  return guidanceForDeployment(articles.filter((a) => a.crop === normalizeCrop(crop)));
}

/**
 * One page of answers that staff should see. Farmer details stay out of the
 * list. An outside reviewer gets only their own open cases, without staff names.
 */
export async function getReviewQueue(view: QueueView, page: number) {
  const staff = await getCurrentMember();
  const queue = await queuePage(staff.id, staff.outside ? "mine" : QUEUE_VIEWS.includes(view) ? view : "pending", page, staff.outside);
  return !staff.outside ? queue
    : { ...queue, items: queue.items.map((item) => ({ ...item, assignee: null, backup: null, assignee_name: null, backup_name: null })) };
}

const personSchema = z.string().min(1).max(200).nullable();
const assignmentSchema = z.object({
  assessmentId: z.number().int().positive().max(2_147_483_647),
  assignee: personSchema,
  backup: personSchema,
  was: z.object({ assignee: personSchema, backup: personSchema }),
});

/** Choose a case's reviewer and backup. Refusals are returned, not thrown. */
export async function assignReview(input: z.infer<typeof assignmentSchema>): Promise<{ error?: string }> {
  const staff = await getCurrentStaff();
  const { assessmentId, was, ...next } = assignmentSchema.parse(input);
  const error = await db.transaction((tx) => assignCase(tx, staff.id, assessmentId, next, was));
  return error ? { error } : {};
}

/** Record a staff decision about one answer. Refusals are returned, not thrown. */
export async function recordSafetyReview(input: ReviewInput): Promise<{ error?: string }> {
  const staff = await getCurrentMember();
  const parsed = reviewSchema.safeParse(input);
  if (!parsed.success) return { error: "Could not save the review. Check the decision, notes and correction." };
  const error = await db.transaction((tx) => saveReview(tx, staff.id, parsed.data, staff.role));
  return error ? { error } : {};
}

/** Record contact, a visit decision and the next check, or close a case. Refusals are returned. */
export async function recordCaseUpdate(input: CaseUpdateInput): Promise<{ error?: string }> {
  const staff = await getCurrentStaff();
  const parsed = caseUpdateSchema.safeParse(input);
  if (!parsed.success) return { error: "Could not save this entry. Check the date and what happened." };
  const error = await db.transaction((tx) => saveCaseUpdate(tx, staff.id, parsed.data));
  return error ? { error } : {};
}

/** List human safety reviews for one assessment, newest first. */
export async function getSafetyReviews(assessmentId: number) {
  const member = await getCurrentMember();
  if (member.outside && !(await readCases(sql`c.id = ${assessmentId} and ${reviewerCase(member.id)}`)).length) return [];

  return db
    .select({
      ...getTableColumns(safetyReviews),
      reviewer: sql<string | null>`(select u.name from "user" u where u.id = safety_reviews.admin_id)`,
    })
    .from(safetyReviews)
    .where(eq(safetyReviews.assessmentId, assessmentId))
    .orderBy(desc(safetyReviews.id));
}

/**
 * Delete a guest chat for someone who asked after their 24 hours. A signed-in
 * farmer deletes their own. An open case must be closed first, so a report of
 * harm cannot disappear this way.
 */
export async function deleteGuestChat(link: string): Promise<{ error?: string }> {
  const staff = await getCurrentStaff();
  if (staff.role !== "admin") return { error: "Only an administrator can delete a guest chat." };
  const id = await findChat(link);
  const [found] = id ? await db.select({ owner: conversations.userId }).from(conversations).where(eq(conversations.id, id)) : [];
  if (!id || !found?.owner.startsWith("guest:")) return { error: "This is not a guest chat, or it has already been deleted." };
  if ((await readCases(sql`c.pending and c.conversation_id = ${id}`)).length) return { error: "This chat has an open case. Close the case first." };
  await deleteChat(found.owner, id, (tx) => tx.insert(adminAuditEvents).values({
    adminId: staff.id, action: "delete_guest_chat", targetType: "conversation", targetId: String(id),
  }));
  return {};
}

/**
 * Get an individual conversation for admin review.
 * Unlike the farmer-scoped getConversation, this does not require the
 * caller to own the conversation. Logs an audit event for this access.
 *
 * An outside reviewer gets only the answers assigned to them and the messages
 * that led to them. Later messages, other answers, contact numbers, staff
 * follow-up notes and the owner's id are left out.
 */
export async function getAdminConversation(link: string) {
  const member = await getCurrentMember();
  const conversationId = await findChat(link);
  if (!conversationId) return null;
  const own = member.outside
    ? (await readCases(sql`c.conversation_id = ${conversationId} and ${reviewerCase(member.id)}`)).map(({ id }) => id) : null;
  if (own && !own.length) return null;

  const conversation = await db
    .select({
      publicId: conversations.publicId, title: conversations.title, crop: conversations.crop, updatedAt: conversations.updatedAt,
      guest: sql<boolean>`${conversations.userId} like 'guest:%'`,
    })
    .from(conversations)
    .where(eq(conversations.id, conversationId))
    .limit(1);

  if (conversation.length === 0) {
    return null;
  }

  const conversationMessages = await db
    .select()
    .from(messages)
    .where(and(eq(messages.conversationId, conversationId), own ? upToAssigned(own) : undefined))
    .orderBy(messages.createdAt);

  // Batched image query instead of one query per message (N+1).
  const imagesByMessage = new Map<
    number,
    Array<{ id: string }>
  >();
  if (conversationMessages.length > 0) {
    const imageRows = await db
      .select({ id: messageImages.publicId, messageId: messageImages.messageId })
      .from(messageImages)
      .where(
        inArray(
          messageImages.messageId,
          conversationMessages.map((message) => message.id)
        )
      )
      .orderBy(messageImages.createdAt);

    for (const image of imageRows) {
      const list = imagesByMessage.get(image.messageId) ?? [];
      list.push({ id: image.id });
      imagesByMessage.set(image.messageId, list);
    }
  }

  const messagesWithImages = conversationMessages.map((message) => ({
    ...message,
    images: imagesByMessage.get(message.id) ?? [],
  }));

  // Return every assessment so the review page can show the specific flagged
  // one rather than always the first assessment in the conversation.
  const assessmentsList = await db
    .select({ ...getTableColumns(assessments), withdrawn })
    .from(assessments)
    .where(and(eq(assessments.conversationId, conversationId), own ? inArray(assessments.id, own) : undefined))
    .orderBy(asc(assessments.createdAt));
  const sources = await db
    .select({
      assessmentId: assessmentSources.assessmentId,
      id: knowledgeArticles.id,
      problem: knowledgeArticles.problem,
      revision: knowledgeArticles.revision,
      status: knowledgeArticles.status,
      provenance: knowledgeArticles.provenance,
      reviewer: knowledgeArticles.reviewer,
      sourcePublisher: knowledgeArticles.sourcePublisher,
      sourceTitle: knowledgeArticles.sourceTitle,
    })
    .from(assessmentSources)
    .innerJoin(assessments, eq(assessments.id, assessmentSources.assessmentId))
    .innerJoin(knowledgeArticles, eq(knowledgeArticles.id, assessmentSources.articleId))
    .where(eq(assessments.conversationId, conversationId))
    .orderBy(asc(knowledgeArticles.problem));

  const reports = await db
    .select({
      id: answerReports.id, assessmentId: answerReports.assessmentId, source: answerReports.source,
      reason: answerReports.reason, details: answerReports.details, createdAt: answerReports.createdAt,
    })
    .from(answerReports)
    .innerJoin(assessments, eq(assessments.id, answerReports.assessmentId))
    .where(eq(assessments.conversationId, conversationId))
    .orderBy(asc(answerReports.id));

  const inChat = sql`(select a.id from assessments a where a.conversation_id = ${conversationId})`;
  const [cases, staff, feedback, updates, permissions, checks] = await Promise.all([
    readCases(sql`c.conversation_id = ${conversationId}`), reviewStaff(),
    db.select().from(followUps).where(eq(followUps.conversationId, conversationId)).orderBy(asc(followUps.id)),
    db.select({
      ...getTableColumns(caseUpdates),
      author: sql<string | null>`(select u.name from "user" u where u.id = case_updates.admin_id)`,
    }).from(caseUpdates).where(sql`${caseUpdates.assessmentId} in ${inChat}`).orderBy(desc(caseUpdates.id)),
    db.select().from(contactPermissions).where(sql`${contactPermissions.assessmentId} in ${inChat}`),
    db.select().from(cropChecks).where(sql`${cropChecks.assessmentId} in ${inChat}`),
  ]);

  // Log audit event for individual report access
  await logAdminAuditEvent(member.id, {
    action: "view_report",
    targetType: "conversation",
    targetId: String(conversationId),
    metadata: { role: member.role, scope: own ? "assigned cases" : "all cases", ...(own ? { assessments: own } : {}) },
  });

  return {
    ...conversation[0],
    messages: messagesWithImages,
    assessments: assessmentsList.map((assessment) => ({
      ...assessment,
      // Names this answer in a link.
      question: conversationMessages.find((message) => message.id === assessment.messageId)?.publicId,
      sources: sources.filter((source) => source.assessmentId === assessment.id),
      reports: reports.filter((report) => report.assessmentId === assessment.id),
      feedback: feedback.filter((item) => item.messageId === assessment.assistantMessageId),
      check: checks.find((item) => item.assessmentId === assessment.id) ?? null,
      updates: own ? [] : updates.filter((item) => item.assessmentId === assessment.id),
      permission: own ? null : permissions.find((item) => item.assessmentId === assessment.id) ?? null,
      case: cases.find((item) => item.id === assessment.id) ?? null,
    })),
    staff: own ? [] : staff,
    outside: member.outside,
  };
}

/**
 * Get admin overview metrics (aggregate data only).
 */
export async function getAdminOverview() {
  await getCurrentStaff();

  // One round trip and a consistent snapshot for all five dashboard counts.
  const { rows: [counts] } = await db.execute(sql`
    SELECT
      (SELECT count(*) FROM "user" WHERE role = 'farmer') AS farmers,
      (SELECT count(*) FROM conversations) AS conversations,
      (SELECT count(DISTINCT m.conversation_id)
         FROM messages m JOIN message_images mi ON mi.message_id = m.id
        WHERE m.role = 'user') AS crop_reports,
      (SELECT count(*) FROM ${reviewCases} c WHERE c.pending) AS needs_review,
      (SELECT count(*) FROM ${enquiries} WHERE ${enquiries.status} = 'new') AS new_enquiries
  `);
  return {
    newEnquiries: Number(counts.new_enquiries),
    farmers: Number(counts.farmers),
    conversations: Number(counts.conversations),
    cropReports: Number(counts.crop_reports),
    needsReview: Number(counts.needs_review),
  };
}

export type AiTelemetrySummary = {
  windowHours: number;
  total: number;
  ok: number;
  filtered: number;
  fallback: number;
  error: number;
  /** Share of attempts that needed the safe fallback or failed outright. */
  degradedRate: number;
  avgLatencyMs: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  safetyFlagTotal: number;
  imageFailureTotal: number;
  inputTokens: number;
  outputTokens: number;
  /** Estimated at configured rates, stored as integer micro-USD. */
  estimatedCostMicroUsd: number;
  costPerAssessmentMicroUsd: number;
  /** Cancelled calls that Google may charge for but never reported. */
  unreportedCalls: number;
  /** Guest questions in 24 hours, and visits turned away in 7 days. Counts only. */
  guests: Awaited<ReturnType<typeof guestUse>>;
  quotaFailures: number;
  imageBytesOriginal: number;
  imageBytesSent: number;
  imageOptimized: number;
  queue: {
    queued: number;
    running: number;
    dead: number;
  };
  dailyTrend: Array<{
    day: string;
    total: number;
    errors: number;
    quotaFailures: number;
    avgLatencyMs: number;
    p95LatencyMs: number;
    estimatedCostMicroUsd: number;
  }>;
  recentIssues: Array<{
    id: number;
    outcome: string;
    failureKind: string;
    modelRequested: string;
    modelUsed: string | null;
    latencyMs: number;
    safetyFlagCount: number;
    imageFailed: number;
    validationOutcome: string;
    inputTokens: number;
    outputTokens: number;
    estimatedCostMicroUsd: number;
    createdAt: Date;
  }>;
};

/**
 * Aggregate AI pipeline health for the admin dashboard.
 *
 * Reads only the metadata-only `ai_events` table — never farmer text or model
 * output. Aggregates are computed in the database so the dashboard stays fast
 * as event volume grows. `windowHours` bounds how far back the counts look.
 */
export async function getAiTelemetrySummary(
  windowHours = 24
): Promise<AiTelemetrySummary> {
  await getCurrentStaff();

  const safeWindow = Number.isFinite(windowHours)
    ? Math.min(24 * 30, Math.max(1, Math.trunc(windowHours)))
    : 24;

  const summaryQuery = db.execute(sql`
    SELECT
      count(*)::int AS total,
      count(*) FILTER (WHERE outcome = 'ok')::int AS ok,
      count(*) FILTER (WHERE outcome = 'filtered')::int AS filtered,
      count(*) FILTER (WHERE outcome = 'fallback')::int AS fallback,
      count(*) FILTER (WHERE outcome = 'error')::int AS error,
      coalesce(avg(latency_ms), 0)::int AS avg_latency_ms,
      coalesce(
        percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms),
        0
      )::int AS p50_latency_ms,
      coalesce(
        percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms),
        0
      )::int AS p95_latency_ms,
      coalesce(sum(safety_flag_count), 0)::int AS safety_flag_total,
      coalesce(sum(image_failed), 0)::int AS image_failure_total,
      coalesce(sum(input_tokens), 0)::bigint AS input_tokens,
      coalesce(sum(output_tokens), 0)::bigint AS output_tokens,
      coalesce(sum(estimated_cost_micro_usd), 0)::bigint AS estimated_cost_micro_usd,
      coalesce(sum(unreported_calls), 0)::int AS unreported_calls,
      count(*) FILTER (WHERE failure_kind = 'quota')::int AS quota_failures,
      coalesce(sum(image_bytes_original), 0)::bigint AS image_bytes_original,
      coalesce(sum(image_bytes_sent), 0)::bigint AS image_bytes_sent,
      coalesce(sum(image_optimized), 0)::int AS image_optimized
    FROM ai_events
    WHERE created_at >= now() - make_interval(hours => ${safeWindow})
  `);

  const trendQuery = db.execute(sql`
    WITH days AS (
      SELECT generate_series(
        current_date - make_interval(days => 13),
        current_date,
        interval '1 day'
      )::date AS day
    )
    SELECT
      to_char(days.day, 'YYYY-MM-DD') AS day,
      count(events.id)::int AS total,
      count(events.id) FILTER (WHERE events.outcome = 'error')::int AS errors,
      count(events.id) FILTER (
        WHERE events.failure_kind = 'quota'
      )::int AS quota_failures,
      coalesce(avg(events.latency_ms), 0)::int AS avg_latency_ms,
      coalesce(
        percentile_cont(0.95) WITHIN GROUP (ORDER BY events.latency_ms),
        0
      )::int AS p95_latency_ms,
      coalesce(sum(events.estimated_cost_micro_usd), 0)::bigint AS estimated_cost_micro_usd
    FROM days
    LEFT JOIN ai_events events
      ON events.created_at >= days.day
      AND events.created_at < days.day + interval '1 day'
    GROUP BY days.day
    ORDER BY days.day
  `);

  const queueQuery = db.execute(sql`
    SELECT
      count(*) FILTER (WHERE status = 'queued')::int AS queued,
      count(*) FILTER (WHERE status = 'running')::int AS running,
      count(*) FILTER (WHERE status = 'dead')::int AS dead
    FROM assessment_jobs
  `);

  const issuesQuery = db
    .select({
      id: aiEvents.id,
      outcome: aiEvents.outcome,
      failureKind: aiEvents.failureKind,
      modelRequested: aiEvents.modelRequested,
      modelUsed: aiEvents.modelUsed,
      latencyMs: aiEvents.latencyMs,
      safetyFlagCount: aiEvents.safetyFlagCount,
      imageFailed: aiEvents.imageFailed,
      validationOutcome: aiEvents.validationOutcome,
      inputTokens: aiEvents.inputTokens,
      outputTokens: aiEvents.outputTokens,
      estimatedCostMicroUsd: aiEvents.estimatedCostMicroUsd,
      createdAt: aiEvents.createdAt,
    })
    .from(aiEvents)
    .where(ne(aiEvents.outcome, "ok"))
    .orderBy(desc(aiEvents.createdAt))
    .limit(10);

  const [summaryResult, trendResult, queueResult, recentIssues] = await Promise.all([
    summaryQuery, trendQuery, queueQuery, issuesQuery,
  ]);
  const row = (summaryResult.rows[0] ?? {}) as Record<string, unknown>;
  const num = (value: unknown) => Number(value ?? 0);
  const total = num(row.total);
  const fallback = num(row.fallback);
  const error = num(row.error);
  const estimatedCostMicroUsd = num(row.estimated_cost_micro_usd);

  const dailyTrend = trendResult.rows.map((trend) => {
    const trendRow = trend as Record<string, unknown>;
    return {
      day: String(trendRow.day),
      total: num(trendRow.total),
      errors: num(trendRow.errors),
      quotaFailures: num(trendRow.quota_failures),
      avgLatencyMs: num(trendRow.avg_latency_ms),
      p95LatencyMs: num(trendRow.p95_latency_ms),
      estimatedCostMicroUsd: num(trendRow.estimated_cost_micro_usd),
    };
  });

  const queueRow = (queueResult.rows[0] ?? {}) as Record<string, unknown>;

  return {
    windowHours: safeWindow,
    total,
    ok: num(row.ok),
    filtered: num(row.filtered),
    fallback,
    error,
    degradedRate: total > 0 ? (fallback + error) / total : 0,
    avgLatencyMs: num(row.avg_latency_ms),
    p50LatencyMs: num(row.p50_latency_ms),
    p95LatencyMs: num(row.p95_latency_ms),
    safetyFlagTotal: num(row.safety_flag_total),
    imageFailureTotal: num(row.image_failure_total),
    inputTokens: num(row.input_tokens),
    outputTokens: num(row.output_tokens),
    estimatedCostMicroUsd,
    costPerAssessmentMicroUsd:
      total > 0 ? Math.round(estimatedCostMicroUsd / total) : 0,
    unreportedCalls: num(row.unreported_calls),
    guests: await guestUse(),
    quotaFailures: num(row.quota_failures),
    imageBytesOriginal: num(row.image_bytes_original),
    imageBytesSent: num(row.image_bytes_sent),
    imageOptimized: num(row.image_optimized),
    queue: {
      queued: num(queueRow.queued),
      running: num(queueRow.running),
      dead: num(queueRow.dead),
    },
    dailyTrend,
    recentIssues,
  };
}

const today = sql`(now() at time zone 'Africa/Lagos')::date`;
/** No first reply in time, or the next step is due today or earlier. */
const needsAction = sql`(e.status = 'new' and e.created_at < now() - make_interval(hours => ${REPLY_HOURS}::int)
  or e.status <> 'resolved' and p.next_on <= ${today})`;

type EnquiryRow = {
  id: number; createdAt: string; status: string; topic: string; name: string; email: string; message: string;
  organisation: string | null; area: string | null; crops: string | null; groupSize: string | null;
  late: boolean; due: boolean; owner: string; ownerName: string | null; nextStep: string; nextOn: string | null;
  stage: PartnerStage | null; cases: number | null; paidNaira: number | null; decideOn: string | null; plannedAt: string | null;
};

export async function getEnquiries(filter: string, page: number) {
  const staff = await getCurrentStaff();
  const pageSize = 12;
  const status = filter === "action" || Object.hasOwn(statuses, filter) ? filter : "all";
  const [{ rows: [counts] }, { rows: people }, { rows: stages }] = await Promise.all([
    db.execute<Record<string, number | null> & { all: number; reply: number | null }>(sql`
      select count(*)::int as all, count(*) filter (where e.status = 'new')::int as new, count(*) filter (where e.status = 'active')::int as active,
        count(*) filter (where e.status = 'resolved')::int as resolved, count(*) filter (where ${needsAction})::int as action,
        percentile_cont(0.5) within group (order by extract(epoch from e.replied_at - e.created_at) / 3600)
          filter (where e.replied_at is not null and e.created_at > now() - interval '30 days')::float as reply
      from enquiries e left join enquiry_plans p on p.enquiry_id = e.id`),
    db.execute<{ id: string; name: string }>(sql`select id, name from "user" where role in ('manager', 'admin') and not banned order by lower(name), id`),
    db.execute<{ stage: PartnerStage | null; partners: number; cases: number; paid: number }>(sql`
      select p.stage, count(*)::int as partners, coalesce(sum(p.cases), 0)::int as cases, coalesce(sum(p.paid_naira), 0)::float as paid
      from enquiries e left join enquiry_plans p on p.enquiry_id = e.id where e.topic = 'pilot' group by p.stage`),
  ]);
  const pages = Math.max(1, Math.ceil(Number(counts[status]) / pageSize));
  const current = Number.isSafeInteger(page) ? Math.min(Math.max(page, 1), pages) : 1;
  const { rows } = await db.execute<EnquiryRow>(sql`
    select e.id, e.created_at as "createdAt", e.status, e.topic, e.name, e.email, e.message, e.organisation, e.area, e.crops, e.group_size as "groupSize",
      e.status = 'new' and e.created_at < now() - make_interval(hours => ${REPLY_HOURS}::int) as late,
      coalesce(e.status <> 'resolved' and p.next_on <= ${today}, false) as due,
      coalesce(u.id, '') as owner, u.name as "ownerName", coalesce(p.next_step, '') as "nextStep", p.next_on::text as "nextOn",
      p.stage, p.cases, p.paid_naira as "paidNaira", p.decide_on::text as "decideOn", p.updated_at::text as "plannedAt"
    from enquiries e left join enquiry_plans p on p.enquiry_id = e.id
      left join "user" u on u.id = p.owner_id and u.role in ('manager', 'admin') and not u.banned
    where ${status === "all" ? sql`true` : status === "action" ? needsAction : sql`e.status = ${status}`}
    order by e.created_at desc, e.id desc limit ${pageSize} offset ${(current - 1) * pageSize}`);
  return { rows, counts, pages, current, status, people, stages, canDelete: staff.role === "admin" };
}

export async function updateEnquiry(id: number, from: string, to: string) {
  const admin = await getCurrentStaff();
  if (!Number.isSafeInteger(id) || !Object.hasOwn(statuses, from) || !Object.hasOwn(statuses, to)) return false;
  return db.transaction(async tx => {
    const [updated] = await tx.update(enquiries).set({ status: to, ...(from === "new" ? { repliedAt: sql`coalesce(${enquiries.repliedAt}, now())` } : {}) })
      .where(and(eq(enquiries.id, id), eq(enquiries.status, from))).returning({ id: enquiries.id });
    if (!updated) return false;
    await tx.insert(adminAuditEvents).values({
      adminId: admin.id, action: "enquiry_status", targetType: "enquiry",
      targetId: String(id), metadata: JSON.stringify({ from, to }),
    });
    return true;
  });
}

const blank = z.literal("").transform(() => null);
const amount = z.union([blank, z.coerce.number().int().min(0).max(2_000_000_000)]);
const planSchema = z.object({
  owner: z.union([blank, z.string().max(200)]), nextStep: z.string().trim().max(300), nextOn: z.union([blank, z.iso.date()]),
  stage: z.union([blank, z.enum(Object.keys(PARTNER_STAGES) as PartnerStage[])]).default(null), cases: amount.default(null), paidNaira: amount.default(null), decideOn: z.union([blank, z.iso.date()]).default(null),
});

/** Say who follows up and when. `seen` is when the plan on screen was saved, so one person cannot silently undo another's. */
export async function planEnquiry(id: number, seen: string | null, form: FormData): Promise<{ error?: string }> {
  const staff = await getCurrentStaff();
  const parsed = planSchema.safeParse(Object.fromEntries(form));
  if (!Number.isSafeInteger(id) || !parsed.success) return { error: "Check the dates and amounts. Use whole numbers." };
  const plan = parsed.data;
  if (plan.nextOn && !plan.nextStep) return { error: "Say what the next step is." };
  return db.transaction(async (tx) => {
    const { rows: [now] } = await tx.execute<{ topic: string; at: string | null }>(sql`
      select e.topic, (select p.updated_at::text from enquiry_plans p where p.enquiry_id = e.id) as at from enquiries e where e.id = ${id} for update`);
    if (!now) return { error: "This enquiry has been deleted." };
    if (now.at !== seen) return { error: "Someone else changed this plan. Refresh the page and check it." };
    if (plan.owner) {
      const { rows } = await tx.execute(sql`select 1 from "user" where id = ${plan.owner} and role in ('manager', 'admin') and not banned`);
      if (!rows.length) return { error: "That person no longer has access. Choose someone else." };
    }
    const partner = now.topic === "pilot";
    if (partner && (plan.stage === "paid" || plan.stage === "renewed") && !plan.paidNaira) return { error: "Enter the amount received before marking this as paid." };
    const row = sql`${plan.owner}, ${plan.nextStep}, ${plan.nextOn}::date, ${partner ? plan.stage : null}, ${partner ? plan.cases : null}::int, ${partner ? plan.paidNaira : null}::int, ${partner ? plan.decideOn : null}::date, ${staff.id}, now()`;
    await tx.execute(sql`insert into enquiry_plans (enquiry_id, owner_id, next_step, next_on, stage, cases, paid_naira, decide_on, updated_by, updated_at) values (${id}, ${row})
      on conflict (enquiry_id) do update set (owner_id, next_step, next_on, stage, cases, paid_naira, decide_on, updated_by, updated_at) = (${row})`);
    await tx.insert(adminAuditEvents).values({ adminId: staff.id, action: "plan_enquiry", targetType: "enquiry", targetId: String(id), metadata: JSON.stringify({ owner: plan.owner, stage: partner ? plan.stage : null }) });
    return {};
  });
}

/** For a person who asks for their message to be deleted, once staff have checked it is theirs. */
export async function deleteEnquiry(id: number) {
  const admin = await getCurrentStaff();
  if (admin.role !== "admin" || !Number.isSafeInteger(id)) return false;
  return db.transaction(async tx => {
    const [gone] = await tx.delete(enquiries).where(eq(enquiries.id, id)).returning({ id: enquiries.id });
    if (!gone) return false;
    await logDeletion(tx, "enquiry", String(id));
    await tx.insert(adminAuditEvents).values({
      adminId: admin.id, action: "delete_enquiry", targetType: "enquiry", targetId: String(id),
    });
    return true;
  });
}
