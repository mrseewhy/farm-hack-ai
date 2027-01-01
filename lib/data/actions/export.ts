"use server";

import { recordActivity } from "@/lib/data/activity";
import { headers } from "next/headers";
import { and, sql, getTableColumns, asc, eq, inArray } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/lib/data/dal";
import {
  answerReports,
  assessments,
  contactPermissions,
  conversations,
  cropChecks,
  followUps,
  messageImages,
  messages,
  userConsents,
} from "@/lib/data/dal/schema";
import { correction, hiddenReply, noticeRead, withdrawn, redactReply } from "@/lib/review-policy";

/**
 * Farmer-initiated data export.
 *
 * Returns only rows owned by the authenticated session user, with images joined
 * to their message. This is the "export" half of the retention policy; the cron
 * worker handles scheduled deletion.
 */
export async function exportMyData() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) {
    throw new Error("Not authenticated");
  }

  const userId = session.user.id;
  const ownedConversations = await db
    .select()
    .from(conversations)
    .where(eq(conversations.userId, userId))
    .orderBy(asc(conversations.createdAt));

  const conversationIds = ownedConversations.map((row) => row.id);

  const ownedMessages = conversationIds.length
    ? await db
        .select({ ...getTableColumns(messages), withdrawn: hiddenReply, correction, withdrawalConfirmed: noticeRead })
        .from(messages)
        .where(inArray(messages.conversationId, conversationIds))
        .orderBy(asc(messages.createdAt))
    : [];

  const messageIds = ownedMessages.map((row) => row.id);

  const [ownedImages, ownedAssessments, ownedFollowUps, ownedReports, ownedPermissions, ownedChecks] = await Promise.all([
    messageIds.length
      ? db
          .select()
          .from(messageImages)
          .where(inArray(messageImages.messageId, messageIds))
      : Promise.resolve([]),
    conversationIds.length
      ? db
          .select()
          .from(assessments)
          .where(and(inArray(assessments.conversationId, conversationIds), sql`not ${withdrawn}`))
      : Promise.resolve([]),
    conversationIds.length
      ? db
          .select()
          .from(followUps)
          .where(inArray(followUps.conversationId, conversationIds))
      : Promise.resolve([]),
    conversationIds.length
      ? db
          .select({
            conversationId: assessments.conversationId, messageId: assessments.assistantMessageId,
            source: answerReports.source, reason: answerReports.reason,
            details: answerReports.details, createdAt: answerReports.createdAt,
          })
          .from(answerReports)
          .innerJoin(assessments, eq(assessments.id, answerReports.assessmentId))
          .where(inArray(assessments.conversationId, conversationIds))
          .orderBy(asc(answerReports.id))
      : Promise.resolve([]),
    conversationIds.length
      ? db
          .select({
            conversationId: assessments.conversationId, messageId: assessments.assistantMessageId,
            method: contactPermissions.method, contact: contactPermissions.contact,
            agreedAt: contactPermissions.agreedAt, endedAt: contactPermissions.endedAt,
          })
          .from(contactPermissions)
          .innerJoin(assessments, eq(assessments.id, contactPermissions.assessmentId))
          .where(inArray(assessments.conversationId, conversationIds))
      : Promise.resolve([]),
    conversationIds.length
      ? db
          .select({
            conversationId: assessments.conversationId, messageId: assessments.assistantMessageId,
            action: cropChecks.action, change: cropChecks.change, visit: cropChecks.visit,
            note: cropChecks.note, createdAt: cropChecks.createdAt,
          })
          .from(cropChecks)
          .innerJoin(assessments, eq(assessments.id, cropChecks.assessmentId))
          .where(inArray(assessments.conversationId, conversationIds))
      : Promise.resolve([]),
  ]);

  const consents = await db.select().from(userConsents)
    .where(eq(userConsents.userId, userId)).orderBy(asc(userConsents.id));
  const activity = await db.transaction(async tx => {
    await recordActivity(tx, userId, "export");
    const result = await tx.execute(sql`
      SELECT action, role, created_at AS "createdAt"
      FROM activity_events WHERE user_id = ${userId}
      AND created_at >= now() - interval '365 days' ORDER BY created_at DESC, id DESC
    `);
    return result.rows;
  });
  const accepted = consents.filter(row => row.consentKey === "data_processing").at(-1);
  // Messages go by the id used in links. Row numbers stay on the server.
  const messageNames = new Map(ownedMessages.map((message) => [message.id, message.publicId]));
  const named = <T extends object>(row: T) => Object.fromEntries(Object.entries(row)
    .filter(([key]) => key !== "id" && key !== "conversationId")
    .map(([key, value]) => [key, key === "messageId" || key === "assistantMessageId" ? messageNames.get(value) ?? null : value]));
  return {
    exportedAt: new Date().toISOString(),
    about: {
      included: "Your account details, privacy choices, the last 365 days of account activity, and your saved chats with photo links, answers, feedback, reports and contact permissions.",
      notIncluded: [
        "Messages sent from the Contact page. They are kept apart from accounts, because an email address typed there is not checked.",
        "Notes that staff wrote while checking an answer.",
        "Advice that was withdrawn because it may be unsafe. Any correction is included.",
        "Chats and photos that were already deleted.",
      ],
      questions: `${process.env.BETTER_AUTH_URL ?? ""}/contact?topic=privacy`,
    },
    consentPolicyVersion: accepted?.policyVersion ?? null,
    consents: consents.map(named),
    activity,
    account: {
      id: userId,
      name: session.user.name,
      email: session.user.email,
      preferredLanguage: session.user.preferredLanguage ?? "English",
    },
    conversations: ownedConversations.map((conversation) => ({
      id: conversation.publicId,
      title: conversation.title,
      crop: conversation.crop,
      language: conversation.language,
      createdAt: conversation.createdAt,
      updatedAt: conversation.updatedAt,
      messages: ownedMessages
        .filter((message) => message.conversationId === conversation.id)
        .map((message) => ({
          id: message.publicId,
          role: message.role,
          content: redactReply(message).content,
          withdrawn: message.withdrawn,
          correction: message.correction,
          withdrawalConfirmed: message.withdrawalConfirmed,
          crop: message.crop,
          language: message.language,
          createdAt: message.createdAt,
          images: ownedImages.filter((image) => image.messageId === message.id)
            .map(({ publicId: id, createdAt }) => ({ id, createdAt, link: `${process.env.BETTER_AUTH_URL ?? ""}/api/photos/${id}`, note: "Opens while you are signed in" })),
        })),
      assessments: ownedAssessments.filter((item) => item.conversationId === conversation.id).map(named),
      followUps: ownedFollowUps.filter((item) => item.conversationId === conversation.id).map(named),
      cropChecks: ownedChecks.filter((item) => item.conversationId === conversation.id).map(named),
      reports: ownedReports.filter((item) => item.conversationId === conversation.id).map(named),
      contactPermissions: ownedPermissions.filter((item) => item.conversationId === conversation.id).map(named),
    })),
  };
}
