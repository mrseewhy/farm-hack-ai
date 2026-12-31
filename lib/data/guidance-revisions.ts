import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { adminAuditEvents, knowledgeArticles } from "./dal/schema";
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
 * together. The caller has already checked that `actor` is staff.
 */
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Revision = typeof knowledgeArticles.$inferSelect;
export type RevisionContent = Omit<typeof knowledgeArticles.$inferInsert,
  "id" | "status" | "revision" | "version" | "createdAt" | "updatedAt">;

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
  const [item] = await tx.insert(knowledgeArticles).values({ ...content, status: "draft" }).returning();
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
  const changed = guidanceChanges(base, next).map((change) => change.field);
  if (!changed.length && base.status !== "retired") {
    throw new GuidanceConflict("Nothing was changed, so no new revision was saved.");
  }
  // An expert approved the earlier text, not this one.
  if (changed.some((field) => field !== "reviewer" && field !== "reviewedAt") &&
      !changed.includes("reviewer") && !changed.includes("reviewedAt")) {
    next.reviewer = null;
    next.reviewedAt = null;
  }
  if (isOpen(base)) await setStatus(tx, [base.id], "superseded");
  const [item] = await tx.insert(knowledgeArticles).values({
    ...next, version: base.version, revision: revisions[0].revision + 1, status: "draft",
  }).returning();
  await audit(tx, actor, "update_guidance", item, { from: base.revision, changed });
  return item;
}

export async function submitGuidance(tx: Tx, actor: string, id: number) {
  const { target } = await lockById(tx, id);
  if (target.status !== "draft") throw new GuidanceConflict(STALE);
  await setStatus(tx, [id], "in_review");
  await audit(tx, actor, "submit_guidance_for_review", target);
}

/**
 * Publish a reviewed revision and supersede the one it replaces. `replacesId`
 * is the published revision the reviewer compared it with, or null.
 */
export async function publishGuidance(
  tx: Tx, actor: string, id: number, replacesId: number | null,
  review: { reviewer?: string | null; reviewedAt?: Date | null } = {},
) {
  const { revisions, target } = await lockById(tx, id);
  const active = revisions.find((item) => item.status === "published") ?? null;
  if (target.status === "draft") throw new GuidanceConflict("Send this draft to review before publishing it.");
  if (target.status !== "in_review" || (active?.id ?? null) !== replacesId) throw new GuidanceConflict(STALE);

  const expert = target.provenance === EXPERT_REVIEWED;
  const reviewer = expert ? review.reviewer?.trim() || target.reviewer : null;
  const reviewedAt = expert ? review.reviewedAt ?? target.reviewedAt : null;
  const errors = validatePublication({ ...target, reviewer, reviewedAt }, process.env.REQUIRE_EXPERT_GUIDANCE === "1");
  if (errors.length) throw new GuidanceConflict(errors.join(" "));

  // The old revision steps down first, so there are never two published.
  if (active) await setStatus(tx, [active.id], "superseded");
  await tx.update(knowledgeArticles)
    .set({ status: "published", reviewer, reviewedAt, updatedAt: new Date() }).where(eq(knowledgeArticles.id, id));
  await audit(tx, actor, "publish_guidance", target, { replaced: active?.revision ?? null });
}

/** Withdraw published guidance, or discard an open draft, without a replacement. */
export async function retireGuidance(tx: Tx, actor: string, id: number) {
  const { target } = await lockById(tx, id);
  if (target.status !== "published" && !isOpen(target)) throw new GuidanceConflict(STALE);
  await setStatus(tx, [id], "retired");
  await audit(tx, actor, "retire_guidance", target, { was: target.status });
}
