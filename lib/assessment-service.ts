import { answerBasis, type AnswerBasis, type AnswerDetails } from "@/lib/answer-basis";
import { approved, correction, hiddenReply, withdrawn } from "@/lib/review-policy";
import { db } from "@/lib/data/dal";
import {
  assessments,
  assessmentSources,
  assessmentJobs,
  conversations,
  knowledgeArticles,
  messageImages,
  messages,
  aiEvents,
} from "@/lib/data/dal/schema";
import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import {
  assessCropHealth,
  ProviderFailure,
  MODEL_NAME,
  MAX_HISTORY_MESSAGES,
  type AssessmentResult,
} from "@/lib/ai";
import {
  buildAiEvent,
  classifyProviderFailure,
  logAiEvent,
  type AiEvent,
} from "@/lib/monitoring";
import { buildGuidanceCitations, formatGuidanceContext, guidanceForDeployment, usableGuidanceArticles } from "@/lib/guidance";
import { describesSpread } from "@/lib/triage";
import { turnsForCrop, UNSPECIFIED_CROP } from "@/lib/crops";
import { estimateCostMicroUsd } from "@/lib/cost";
import { refundAttempt, reserveUsage, releaseUsage, UsageUnavailable } from "@/lib/assessment-usage";
import { aiEventToRow } from "@/lib/data/ai-event-row";
import {
  ASSESSMENT_JOB_MAX_ATTEMPTS,
  CONFIG_WAIT_HOURS,
  GUEST_ACCESS_HOURS,
  isJobExhausted,
  MANUAL_ATTEMPTS,
  nextRetryAt,
  RETRY_LANES,
} from "@/lib/jobs";
import { readStoredPhoto } from "@/lib/media";
import { AnswersPaused, answersPaused, requireAnswersRunning } from "@/lib/data/answer-pause";

/**
 * Shared assessment pipeline.
 *
 * The farmer-facing server action and the retry worker both call this module,
 * so there is exactly one place that validates ownership, applies the daily
 * limit, persists the assistant reply, records telemetry, and enqueues a retry.
 * A `"use server"` action must not export internal helpers; keeping them here
 * also makes the worker possible without weakening access control.
 */

export type AssessmentSuccess = {
  assessment: AssessmentResult & { basis: AnswerBasis | null };
  assessmentId: number;
  assistantMessage: { id: number; content: string };
  queued?: false;
};

export type AssessmentQueued = {
  queued: true;
  jobId: number;
  conversationId: number;
  messageId: number;
};

export type AssessmentRunResult = AssessmentSuccess | AssessmentQueued;

export type ExecuteAssessmentInput = {
  userId: string;
  conversationId: number;
  messageId: number;
  language: string;
  /** A worker failure is recorded on the job, not turned into a second job. */
  enqueueOnFailure?: boolean;
  /** A person asked for this. Some tries are kept for the worker. */
  manual?: boolean;
};

/** Build the persisted assistant reply text from a structured assessment. */
export function buildAssistantContent(assessment: AssessmentResult): string {
  const contentParts: string[] = [];
  if (assessment.observedSigns.length > 0) {
    contentParts.push(
      "**Observed signs:**\n" +
        assessment.observedSigns.map((s) => `- ${s}`).join("\n")
    );
  }
  if (assessment.possibleCauses.length > 0) {
    contentParts.push(
      "\n**Possible causes:**\n" +
        assessment.possibleCauses.map((c) => `- ${c}`).join("\n")
    );
  }
  if (assessment.followUpQuestions.length > 0) {
    contentParts.push(
      "\n**Things to check:**\n" +
        assessment.followUpQuestions.map((q) => `- ${q}`).join("\n")
    );
  }
  if (assessment.immediateActions.length > 0) {
    contentParts.push(
      "\n**Suggested actions:**\n" +
        assessment.immediateActions.map((a) => `- ${a}`).join("\n")
    );
  }
  if (assessment.whenToSeekHelp) {
    contentParts.push("\n**When to seek help:**\n" + assessment.whenToSeekHelp);
  }
  if (assessment.uncertainty.level !== "low") {
    contentParts.push(
      `\n**Uncertainty:** ${assessment.uncertainty.level} — ${assessment.uncertainty.reason}`
    );
  }
  if (assessment.imageIssues && assessment.imageIssues.failed > 0) {
    contentParts.push(
      `\n**Photo notice:** ${assessment.imageIssues.failed} of ${assessment.imageIssues.total} attached photo(s) could not be examined. Please upload a clear photo again.`
    );
  }
  return (
    contentParts.join("\n") ||
    "I couldn't generate an assessment. Please try again or describe your symptoms in more detail."
  );
}

/** Drizzle/pg may wrap the original driver error in a `cause`. */
function isUniqueViolation(error: unknown): boolean {
  const candidate = error as { code?: string; cause?: { code?: string } };
  return candidate?.code === "23505" || candidate?.cause?.code === "23505";
}

/**
 * Persist one AI telemetry event and emit it as a structured log line.
 * Monitoring must never break an assessment.
 */
async function recordAiEvent(event: AiEvent, { conversationId, messageId }: { conversationId: number; messageId: number }) {
  logAiEvent(event);

  try {
    await db.insert(aiEvents).values({
      ...aiEventToRow(event, conversationId),
      caseId: sql`(select id from question_metrics where message_id = ${messageId})`,
    });
  } catch (error) {
    console.error("Failed to persist AI telemetry event:", error);
  }
}

/**
 * Return the assessment already stored for a message, with the assistant reply
 * it produced. Repairs a missing reply link once so a retry can finish the job.
 */
async function resolveExistingAssessment(
  conversationId: number,
  messageId: number,
  language: string,
  crop: string
) {
  const [existing] = await db
    .select({
      id: assessments.id,
      structuredResult: assessments.structuredResult,
      withdrawn,
      approved,
      details: assessments.details,
      assistantMessageId: assessments.assistantMessageId,
    })
    .from(assessments)
    .where(eq(assessments.messageId, messageId))
    .limit(1);

  if (!existing) return null;
  if (existing.withdrawn) throw new Error("This assessment has been withdrawn.");

  const assessment = JSON.parse(existing.structuredResult) as AssessmentResult;
  let assistantMessage: { id: number; content: string } | null = null;

  if (existing.assistantMessageId != null) {
    const [linked] = await db
      .select({ id: messages.id, content: messages.content })
      .from(messages)
      .where(eq(messages.id, existing.assistantMessageId))
      .limit(1);
    if (linked) assistantMessage = linked;
  }

  if (!assistantMessage) {
    const [created] = await db
      .insert(messages)
      .values({
        conversationId,
        role: "assistant",
        content: buildAssistantContent(assessment),
        language,
        crop,
        status: "sent",
      })
      .returning({ id: messages.id, content: messages.content });
    assistantMessage = created;
    await db
      .update(assessments)
      .set({ assistantMessageId: created.id })
      .where(eq(assessments.id, existing.id));
  }

  return {
    assessment: { ...assessment, basis: answerBasis(assessment, existing.details, existing.approved) },
    assessmentId: existing.id,
    assistantMessage,
  };
}

/**
 * Enqueue (or re-activate) one retry-later job. The unique message_id index
 * means a duplicate request cannot create a second job. Its attempts follow the
 * question's own count, so queueing again never starts the limit over.
 */
export async function enqueueAssessmentRetry(input: {
  conversationId: number;
  messageId: number;
  userId: string;
  language: string;
  failureKind: string;
}): Promise<number> {
  const now = new Date();
  const [question] = await db.select({ tries: messages.aiAttempts }).from(messages).where(eq(messages.id, input.messageId));
  const attempts = Math.max(0, (question?.tries ?? 0) - 1);
  const availableAt = attempts ? nextRetryAt(now, attempts) : now;
  const [job] = await db
    .insert(assessmentJobs)
    .values({
      conversationId: input.conversationId,
      messageId: input.messageId,
      userId: input.userId,
      language: input.language,
      status: "queued",
      attempts,
      maxAttempts: ASSESSMENT_JOB_MAX_ATTEMPTS,
      availableAt,
      lastError: input.failureKind,
    })
    .onConflictDoUpdate({
      target: assessmentJobs.messageId,
      set: {
        status: "queued",
        attempts,
        availableAt,
        lastError: input.failureKind,
        updatedAt: now,
        completedAt: null,
      },
    })
    .returning({ id: assessmentJobs.id });

  return job.id;
}

/**
 * Run one assessment for a specific user.
 *
 * The caller must already have authenticated the user; every query is still
 * scoped by userId so a worker cannot read another farmer's conversation.
 */
export async function executeAssessment(
  input: ExecuteAssessmentInput
): Promise<AssessmentRunResult> {
  const message = await db
    .select({
      id: messages.id,
      conversationId: messages.conversationId,
      content: messages.content,
      role: messages.role,
      language: messages.language,
      crop: messages.crop,
      awaitingPhoto: messages.awaitingPhoto,
    })
    .from(messages)
    .where(eq(messages.id, input.messageId))
    .limit(1);

  if (!message.length || message[0].role !== "user") {
    throw new Error("Message not found");
  }

  if (message[0].conversationId !== input.conversationId) {
    throw new Error("Message does not belong to the given conversation");
  }

  const conversation = await db
    .select({ userId: conversations.userId })
    .from(conversations)
    .where(eq(conversations.id, input.conversationId))
    .limit(1);

  if (conversation.length === 0 || conversation[0].userId !== input.userId) {
    throw new Error("Access denied to conversation");
  }

  input = { ...input, language: message[0].language };
  // Never answer a photo question without the photo.
  if (message[0].awaitingPhoto) throw new UsageUnavailable("photo");

  // Do not reassess a message that already has an assessment.
  const existing = await resolveExistingAssessment(
    input.conversationId,
    input.messageId,
    input.language,
    message[0].crop
  );
  if (existing) return existing;
  if (await answersPaused()) return holdForResume(input);

  const lease = await reserveUsage(input.userId, input.messageId, input.manual ? 1 + MANUAL_ATTEMPTS : undefined);
  try {
    return await runReservedAssessment(input, message[0].content, message[0].crop);
  } finally {
    try {
      await releaseUsage(input.messageId, lease);
    } catch {
      // The bounded lease expires even if the database briefly goes away.
      console.error("Could not release assessment reservation");
    }
  }
}

/** Keep the question while answers are paused. The worker answers it after they resume. */
async function holdForResume(input: ExecuteAssessmentInput): Promise<AssessmentQueued> {
  if (input.enqueueOnFailure === false) throw new AnswersPaused();
  const { conversationId, messageId } = input;
  const jobId = await enqueueAssessmentRetry({ ...input, failureKind: "paused" });
  return { queued: true, jobId, conversationId, messageId };
}

async function runReservedAssessment(
  input: ExecuteAssessmentInput,
  symptoms: string,
  plant: string
): Promise<AssessmentRunResult> {
  const attachedImages = await db
    .select({ publicId: messageImages.cloudinaryPublicId, publicUrl: messageImages.secureUrl })
    .from(messageImages)
    .where(eq(messageImages.messageId, input.messageId));
  // Read here, so no address for a private photo is passed on. An unreadable
  // photo stays in the list and is counted as one that could not be examined.
  const images = await Promise.all(attachedImages.map(async (img) => ({
    secureUrl: await readStoredPhoto(img)
      .then((bytes) => `data:image/jpeg;base64,${bytes.toString("base64")}`, () => "data:,"),
  })));

  const priorTurns = await db
    .select({
      // A correction takes the place of the advice it replaced.
      role: messages.role, content: sql<string>`coalesce(${correction}, ${messages.content})`,
      language: messages.language, crop: messages.crop,
    })
    .from(messages)
    .where(
      and(
        eq(messages.conversationId, input.conversationId),
        sql`${messages.id} < ${input.messageId}`,
        inArray(messages.crop, [plant, UNSPECIFIED_CROP]),
        sql`(not ${hiddenReply} or ${correction} is not null)`
      )
    )
    .orderBy(desc(messages.id))
    .limit(MAX_HISTORY_MESSAGES);

  const history = turnsForCrop(priorTurns.reverse(), plant).map((turn) => ({
    role: turn.role === "assistant" ? ("assistant" as const) : ("user" as const),
    content: turn.content,
  }));

  // Retrieval is scoped to the confirmed crop. Curated guidance currently exists
  // only for tomato, so an unspecified or other plant gets no reference block
  // rather than tomato advice applied to the wrong crop.
  const published =
    plant === UNSPECIFIED_CROP
      ? []
      : await db
          .select({
            id: knowledgeArticles.id,
            problem: knowledgeArticles.problem,
            signs: knowledgeArticles.signs,
            distinguishingQuestions: knowledgeArticles.distinguishingQuestions,
            approvedActions: knowledgeArticles.approvedActions,
            provenance: knowledgeArticles.provenance,
            reviewer: knowledgeArticles.reviewer,
            reviewedAt: knowledgeArticles.reviewedAt,
            sourcePublisher: knowledgeArticles.sourcePublisher,
            sourceTitle: knowledgeArticles.sourceTitle,
            sourceUrl: knowledgeArticles.sourceUrl,
            sourceAccessedAt: knowledgeArticles.sourceAccessedAt,
            sourceLicense: knowledgeArticles.sourceLicense,
          })
          .from(knowledgeArticles)
          .where(
            and(
              eq(knowledgeArticles.status, "published"),
              eq(knowledgeArticles.crop, plant)
            )
          );

  // Exactly the articles that reach the prompt, so the record matches it.
  const guidanceArticles = usableGuidanceArticles(guidanceForDeployment(published));
  const guidanceContext = formatGuidanceContext(guidanceArticles);
  const guidanceCitations = buildGuidanceCitations(guidanceArticles);

  await db.execute(sql`update question_metrics set started_at = now() where message_id = ${input.messageId}`);
  const startedAt = Date.now();
  let aiResult: Awaited<ReturnType<typeof assessCropHealth>>;
  try {
    aiResult = await assessCropHealth({
      symptoms,
      images,
      language: input.language,
      plant,
      guidanceContext,
      guidanceCitations,
      requireExpertGuidance: process.env.REQUIRE_EXPERT_GUIDANCE === "1",
      history,
    });
  } catch (error) {
    const attempts = error instanceof ProviderFailure ? error.attempts : 1;
    const failureKind = error instanceof ProviderFailure ? error.kind : classifyProviderFailure(
      error instanceof Error ? error.message : String(error)
    );

    const usage = error instanceof ProviderFailure ? error.usage : null;
    if (failureKind === "config") await refundAttempt(input.messageId);

    // Record the failure before doing anything else so provider outages show
    // up in monitoring even if queueing also fails.
    await recordAiEvent(
      buildAiEvent({
        eventType: "assessment",
        modelRequested: MODEL_NAME,
        modelUsed: null,
        fallbackAttempts: attempts,
        fallbackUsed: attempts > 1,
        latencyMs: Date.now() - startedAt,
        imageTotal: images.length,
        validationOutcome: "invalid",
        outcome: "error",
        failureKind,
        ...usage,
        estimatedCostMicroUsd: usage ? estimateCostMicroUsd(usage.inputTokens, usage.outputTokens) : 0,
      }),
      input
    );

    if (input.enqueueOnFailure !== false) {
      try {
        const jobId = await enqueueAssessmentRetry({
          conversationId: input.conversationId,
          messageId: input.messageId,
          userId: input.userId,
          language: input.language,
          failureKind,
        });

        return {
          queued: true,
          jobId,
          conversationId: input.conversationId,
          messageId: input.messageId,
        };
      } catch {
        console.error("Failed to enqueue assessment retry");
      }
    }

    throw error;
  }

  const { assessment, model: assessmentModel, telemetry } = aiResult;
  const assistantContent = buildAssistantContent(assessment);
  const details: AnswerDetails = {
    promptVersion: telemetry.promptVersion,
    modelRequested: telemetry.modelRequested,
    modelUsed: telemetry.modelUsed,
    attempts: telemetry.fallbackAttempts,
    outcome: telemetry.outcome === "ok" || telemetry.outcome === "filtered" ? telemetry.outcome : "fallback",
    crop: plant,
    hasText: symptoms.trim().length > 0,
    photos: {
      total: images.length,
      examined: telemetry.modelUsed ? images.length - telemetry.imageFailed : 0,
    },
    earlierMessages: history.length,
  };
  // A standard message used no sources, even if some were sent to the AI.
  const sourceIds = details.outcome === "fallback" ? [] : guidanceArticles.map(({ id }) => id);

  let saved: {
    assessmentId: number;
    assistantMessage: { id: number; content: string };
  };
  try {
    saved = await db.transaction(async (tx) => {
      await requireAnswersRunning(tx);
      const [record] = await tx
        .insert(assessments)
        .values({
          conversationId: input.conversationId,
          messageId: input.messageId,
          structuredResult: JSON.stringify(assessment),
          model: assessmentModel,
          details,
          spreading: describesSpread(symptoms),
        })
        .returning({ id: assessments.id });
      if (sourceIds.length) {
        await tx.insert(assessmentSources)
          .values(sourceIds.map((articleId) => ({ assessmentId: record.id, articleId })));
      }

      const [assistantMessage] = await tx
        .insert(messages)
        .values({
          conversationId: input.conversationId,
          role: "assistant",
          content: assistantContent,
          language: input.language,
          crop: plant,
          status: "sent",
        })
        .returning({ id: messages.id, content: messages.content });

      await tx
        .update(assessments)
        .set({ assistantMessageId: assistantMessage.id })
        .where(eq(assessments.id, record.id));
      // clock_timestamp, because now() is when this step began.
      await tx.execute(sql`update question_metrics set answered_at = clock_timestamp() where message_id = ${input.messageId}`);

      return {
        assessmentId: record.id,
        assistantMessage,
      };
    });
  } catch (insertError) {
    // The answer was paid for, even though it was not saved.
    await recordAiEvent(buildAiEvent({ ...telemetry, occurredAt: new Date().toISOString() }), input);
    if (insertError instanceof AnswersPaused) {
      await refundAttempt(input.messageId);
      return holdForResume(input);
    }
    if (isUniqueViolation(insertError)) {
      const concurrent = await resolveExistingAssessment(
        input.conversationId,
        input.messageId,
        input.language,
        plant
      );
      if (concurrent) return concurrent;
    }
    throw insertError;
  }

  // A successful manual or worker run clears any stale queued job.
  await db
    .update(assessmentJobs)
    .set({
      status: "succeeded",
      completedAt: new Date(),
      updatedAt: new Date(),
      lastError: null,
    })
    .where(
      and(
        eq(assessmentJobs.messageId, input.messageId),
        ne(assessmentJobs.status, "succeeded")
      )
    );

  await recordAiEvent(
    buildAiEvent({ ...telemetry, occurredAt: new Date().toISOString() }),
    input
  );

  return { assessment: { ...assessment, basis: answerBasis(assessment, details, false) }, ...saved };
}

type ClaimedJob = {
  id: number;
  conversation_id: number;
  message_id: number;
  user_id: string;
  language: string;
  attempts: number;
  max_attempts: number;
  waited_too_long: boolean;
};

/** Close jobs that must not be tried again. */
async function closeFinishedJobs() {
  // Interrupted final attempts must leave running state too.
  await db.execute(sql`
    update assessment_jobs set status = 'dead', completed_at = now(), updated_at = now(),
      last_error = 'Worker lease expired'
    where status = 'running' and updated_at < now() - interval '4 minutes'
      and attempts >= max_attempts
  `);
  // Nobody can open a guest chat after its access ends, so do not pay for an answer.
  await db.execute(sql`
    update assessment_jobs j set status = 'dead', completed_at = now(), updated_at = now(),
      last_error = 'Guest access ended'
    from conversations c
    where c.id = j.conversation_id and j.status = 'queued' and j.user_id like 'guest:%'
      and c.created_at <= now() - make_interval(hours => ${GUEST_ACCESS_HOURS})
  `);
}

/**
 * Claim one job atomically. `FOR UPDATE SKIP LOCKED` lets several runs and a
 * guest's own retry happen at once without doing the same assessment twice.
 * With a conversation, take its waiting job now, even if it is not due yet.
 */
async function claimJob(conversationId?: number): Promise<ClaimedJob | undefined> {
  const ready = conversationId === undefined
    ? sql`(status = 'queued' AND available_at <= now())
         OR (status = 'running' AND updated_at < now() - interval '4 minutes'
             AND attempts < max_attempts)`
    : sql`conversation_id = ${conversationId} AND status = 'queued' AND attempts < ${MANUAL_ATTEMPTS}`;
  const result = await db.execute(sql`
    WITH claimed AS (
      SELECT id
      FROM assessment_jobs
      WHERE ${ready}
      ORDER BY available_at ASC, id ASC
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    UPDATE assessment_jobs job
    SET status = 'running', attempts = job.attempts + 1, updated_at = now()
    FROM claimed
    WHERE job.id = claimed.id
    RETURNING
      job.id,
      job.conversation_id,
      job.message_id,
      job.user_id,
      job.language,
      job.attempts,
      job.max_attempts,
      job.created_at <= now() - make_interval(hours => ${CONFIG_WAIT_HOURS}) as waited_too_long
  `);

  return result.rows[0] as unknown as ClaimedJob | undefined;
}

type JobOutcome = "succeeded" | "retried" | "dead" | "paused" | "busy";

/** Run one claimed job and record how it ended. */
async function runClaimedJob(job: ClaimedJob): Promise<JobOutcome> {
  const ownClaim = and(
    eq(assessmentJobs.id, job.id),
    eq(assessmentJobs.status, "running"),
    eq(assessmentJobs.attempts, job.attempts)
  );
  const finish = (values: Partial<typeof assessmentJobs.$inferInsert>) =>
    db.update(assessmentJobs).set({ ...values, updatedAt: new Date() }).where(ownClaim);
  try {
    await executeAssessment({
      userId: job.user_id,
      conversationId: job.conversation_id,
      messageId: job.message_id,
      language: job.language,
      enqueueOnFailure: false,
    });
    await finish({ status: "succeeded", completedAt: new Date(), lastError: null });
    return "succeeded";
  } catch (error) {
    // None of the next three is a failed attempt.
    if (error instanceof AnswersPaused) {
      await finish({ status: "queued", attempts: job.attempts - 1, lastError: "paused" });
      return "paused";
    }
    if (error instanceof UsageUnavailable && ["running", "cooldown"].includes(error.message)) {
      await finish({ status: "queued", attempts: job.attempts - 1, availableAt: new Date(Date.now() + 60_000) });
      return "busy";
    }
    if (error instanceof ProviderFailure && error.kind === "config" && !job.waited_too_long) {
      await finish({ status: "queued", attempts: job.attempts - 1, lastError: "config", availableAt: new Date(Date.now() + 30 * 60_000) });
      console.error(`Assessment retry job ${job.id} is waiting: the AI set-up is wrong`);
      return "retried";
    }
    const message = error instanceof ProviderFailure ? error.kind : "Assessment could not complete";
    const exhausted = isJobExhausted(job.attempts, job.max_attempts)
      || (error instanceof ProviderFailure && error.kind === "config")
      || (error instanceof UsageUnavailable && error.message === "exhausted");
    await finish(exhausted
      ? { status: "dead", lastError: message, completedAt: new Date() }
      : { status: "queued", availableAt: nextRetryAt(new Date(), job.attempts), lastError: message });
    console.error(
      `Assessment retry job ${job.id} failed (attempt ${job.attempts}/${job.max_attempts}): ${message}`
    );
    return exhausted ? "dead" : "retried";
  }
}

/**
 * Try the waiting question in one chat now. The caller must already have proved
 * who owns the chat. It uses the same attempts as the worker, so pressing Retry
 * cannot add to the total number of AI calls.
 */
export async function retryNow(conversationId: number): Promise<JobOutcome> {
  const job = await claimJob(conversationId);
  return job ? runClaimedJob(job) : "busy";
}

export type JobProcessSummary = {
  processed: number;
  succeeded: number;
  retried: number;
  dead: number;
};

/** Process due retry jobs. Called only by the protected cron route. */
export async function processAssessmentJobs(
  limit = 5
): Promise<JobProcessSummary> {
  const deadline = Date.now() + 195_000;
  const summary: JobProcessSummary = {
    processed: 0,
    succeeded: 0,
    retried: 0,
    dead: 0,
  };
  await closeFinishedJobs();

  // A slow failure takes almost a minute. Several at a time let a full batch
  // finish inside one run. Claim only work we are about to start.
  let left = Math.min(25, limit);
  const lane = async () => {
    while (left > 0 && Date.now() < deadline) {
      left -= 1;
      if (await answersPaused()) return;
      const job = await claimJob();
      if (!job) return;
      summary.processed += 1;
      const outcome = await runClaimedJob(job);
      if (outcome === "paused") return;
      summary[outcome === "busy" ? "retried" : outcome] += 1;
    }
  };
  await Promise.all(Array.from({ length: RETRY_LANES }, lane));

  return summary;
}
