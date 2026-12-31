import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { adminAuditEvents, guidanceReviews, knowledgeArticles } from "./dal/schema";
import type { db } from "./dal/db";
import {
  EXPERT_REVIEWED, guidanceChanges, OPEN_STATUSES, validatePublication, type GuidanceStatus,
} from "@/lib/guidance";

/**
 * Guidance revisions.
 *
 * Saved text never changes: an edit adds the next revision. For one crop and
 * problem there is at most one published and one open (draft or in review)
 * revision, which the database also enforces. Each function runs inside the
 * caller's transaction, so a change and its audit record succeed or fail
 * together. The caller has already checked that `actor` is staff, or for
 * `reviewGuidance` that they are signed in to a team account.
 *
 * Publishing always takes two people: whoever wrote or submitted a revision
 * cannot publish it. Expert-reviewed text also needs a decision made by the
 * named expert, from their own account, on that exact revision.
 */
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Revision = typeof knowledgeArticles.$inferSelect;
export type RevisionContent = Omit<typeof knowledgeArticles.$inferInsert,
  "id" | "status" | "revision" | "version" | "createdAt" | "updatedAt"
  | "reviewer" | "reviewedAt" | "authorId" | "submittedBy" | "expertId">;

/** An expected refusal whose message is safe and useful to show to staff. */
export class GuidanceConflict extends Error {}

const STALE = "Someone else changed this guidance after you opened it, so nothing was saved. Copy any text you need, then close this and check the latest revision.";

export const cleanProblem = (problem: string) => problem.trim().replace(/\s+/g, " ");

/** Take turns per crop and problem, then read its revisions, newest first. */
async function lockRevisions(tx: Tx, crop: string, problem: string): Promise<Revision[]> {
  const key = `guidance:${crop}:${problem.toLowerCase()}`;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
  return tx.select().from(knowledgeArticles)
    .where(and(eq(knowledgeArticles.crop, crop), sql`lower(${knowledgeArticles.problem}) = lower(${problem})`))
    .orderBy(desc(knowledgeArticles.revision));
}

async function lockById(tx: Tx, id: number) {
  const [found] = await tx.select().from(knowledgeArticles).where(eq(knowledgeArticles.id, id)).limit(1);
  if (!found) throw new GuidanceConflict("This guidance could not be found.");
  const revisions = await lockRevisions(tx, found.crop, found.problem);
  // Read again under the lock. The first read may already be out of date.
  return { revisions, target: revisions.find((item) => item.id === id)! };
}

const isOpen = (item: Revision) => (OPEN_STATUSES as readonly string[]).includes(item.status);

async function setStatus(tx: Tx, ids: number[], status: GuidanceStatus) {
  if (!ids.length) return;
  await tx.update(knowledgeArticles).set({ status, updatedAt: new Date() }).where(inArray(knowledgeArticles.id, ids));
}

async function audit(tx: Tx, actor: string, action: string, item: Revision, metadata: Record<string, unknown> = {}) {
  await tx.insert(adminAuditEvents).values({
    adminId: actor, action, targetType: "knowledge_article", targetId: String(item.id),
    metadata: JSON.stringify({ crop: item.crop, problem: item.problem, revision: item.revision, ...metadata }),
  });
}

export async function createGuidance(tx: Tx, actor: string, input: RevisionContent) {
  const content = { ...input, crop: input.crop!, problem: cleanProblem(input.problem) };
  if ((await lockRevisions(tx, content.crop, content.problem)).length) {
    throw new GuidanceConflict("The library already has guidance for this crop and problem. Edit that article instead.");
  }
  const [item] = await tx.insert(knowledgeArticles).values({ ...content, status: "draft", authorId: actor }).returning();
  await audit(tx, actor, "create_guidance", item);
  return item;
}

/**
 * Save an edit of `baseId` as the next revision, back in draft. The base must
 * still be the revision an editor should start from: the open one if there is
 * one, otherwise the published one, otherwise the newest.
 */
export async function reviseGuidance(tx: Tx, actor: string, baseId: number, input: RevisionContent) {
  const { revisions, target: base } = await lockById(tx, baseId);
  const current = revisions.find(isOpen) ?? revisions.find((item) => item.status === "published") ?? revisions[0];
  if (current.id !== base.id) throw new GuidanceConflict(STALE);

  // The crop and problem identify the article, so an edit cannot move it.
  const next = { ...input, crop: base.crop, problem: base.problem };
  // An expert approved the earlier text, not this one, so their name stays behind.
  const changed = guidanceChanges({ ...base, reviewer: null, reviewedAt: null }, next).map((change) => change.field);
  if (!changed.length && base.status !== "retired") {
    throw new GuidanceConflict("Nothing was changed, so no new revision was saved.");
  }
  if (isOpen(base)) await setStatus(tx, [base.id], "superseded");
  const [item] = await tx.insert(knowledgeArticles).values({
    ...next, version: base.version, revision: revisions[0].revision + 1, status: "draft", authorId: actor,
  }).returning();
  await audit(tx, actor, "update_guidance", item, { from: base.revision, changed });
  return item;
}

export async function submitGuidance(tx: Tx, actor: string, id: number) {
  const { target } = await lockById(tx, id);
  if (target.status !== "draft") throw new GuidanceConflict(STALE);
  await setStatus(tx, [id], "in_review");
  await tx.update(knowledgeArticles).set({ submittedBy: actor }).where(eq(knowledgeArticles.id, id));
  await audit(tx, actor, "submit_guidance_for_review", target);
}

const wrote = (item: Revision, person: string) => item.authorId === person || item.submittedBy === person;

/** Ask one person to check this revision. An earlier decision no longer counts. */
export async function assignGuidanceReview(tx: Tx, actor: string, id: number, expertId: string) {
  const { target } = await lockById(tx, id);
  if (target.status !== "in_review" || target.provenance !== EXPERT_REVIEWED) throw new GuidanceConflict(STALE);
  if (wrote(target, expertId)) throw new GuidanceConflict("The expert must be someone who did not write or submit this revision.");
  const { rows } = await tx.execute(sql`select 1 from "user" where id = ${expertId}
    and role in ('admin', 'manager', 'reviewer') and banned is not true for share`);
  if (!rows.length) throw new GuidanceConflict("That person can no longer review guidance. Choose someone else.");
  await tx.update(knowledgeArticles).set({ expertId, reviewer: null, reviewedAt: null, updatedAt: new Date() })
    .where(eq(knowledgeArticles.id, id));
  await audit(tx, actor, "assign_guidance_review", target, { expertId });
}

/** Record the assigned expert's own decision. The latest one counts. */
export async function reviewGuidance(
  tx: Tx, actor: { id: string; name: string; role: string }, id: number, decision: "approved" | "changes", notes: string,
) {
  const { target } = await lockById(tx, id);
  if (target.status !== "in_review" || target.expertId !== actor.id) {
    throw new GuidanceConflict("This revision is no longer waiting for you.");
  }
  if (wrote(target, actor.id)) throw new GuidanceConflict("You wrote or submitted this revision, so someone else must check it.");
  const [review] = await tx.insert(guidanceReviews)
    .values({ articleId: id, reviewerId: actor.id, reviewerName: actor.name, decision, notes }).returning();
  const approved = decision === "approved";
  await tx.update(knowledgeArticles).set({
    reviewer: approved ? actor.name : null, reviewedAt: approved ? review.createdAt : null, updatedAt: new Date(),
  }).where(eq(knowledgeArticles.id, id));
  await audit(tx, actor.id, "review_guidance", target, { decision, reviewId: review.id, role: actor.role, scope: "assigned revision" });
}

/**
 * Publish a reviewed revision and supersede the one it replaces. `replacesId`
 * is the published revision the publisher compared it with, or null.
 */
export async function publishGuidance(tx: Tx, actor: string, id: number, replacesId: number | null) {
  const { revisions, target } = await lockById(tx, id);
  const active = revisions.find((item) => item.status === "published") ?? null;
  if (target.status === "draft") throw new GuidanceConflict("Send this draft to review before publishing it.");
  if (target.status !== "in_review" || (active?.id ?? null) !== replacesId) throw new GuidanceConflict(STALE);

  if (wrote(target, actor)) {
    throw new GuidanceConflict("You wrote or submitted this revision, so someone else must publish it.");
  }

  const expert = target.provenance === EXPERT_REVIEWED;
  const [review] = expert ? await tx.select().from(guidanceReviews)
    .where(eq(guidanceReviews.articleId, id)).orderBy(desc(guidanceReviews.id)).limit(1) : [];
  if (expert && (review?.decision !== "approved" || review.reviewerId !== target.expertId)) {
    throw new GuidanceConflict("The assigned expert must approve this revision from their own account before it is published.");
  }
  const reviewer = review?.reviewerName ?? null;
  const reviewedAt = review?.createdAt ?? null;
  const errors = validatePublication({ ...target, reviewer, reviewedAt }, process.env.REQUIRE_EXPERT_GUIDANCE === "1");
  if (errors.length) throw new GuidanceConflict(errors.join(" "));

  // The old revision steps down first, so there are never two published.
  if (active) await setStatus(tx, [active.id], "superseded");
  await tx.update(knowledgeArticles)
    .set({ status: "published", reviewer, reviewedAt, updatedAt: new Date() }).where(eq(knowledgeArticles.id, id));
  await audit(tx, actor, "publish_guidance", target, {
    replaced: active?.revision ?? null, author: target.authorId, submittedBy: target.submittedBy, expertReview: review?.id ?? null,
  });
}

/** Withdraw published guidance, or discard an open draft, without a replacement. */
export async function retireGuidance(tx: Tx, actor: string, id: number) {
  const { target } = await lockById(tx, id);
  if (target.status !== "published" && !isOpen(target)) throw new GuidanceConflict(STALE);
  await setStatus(tx, [id], "retired");
  await audit(tx, actor, "retire_guidance", target, { was: target.status });
}
