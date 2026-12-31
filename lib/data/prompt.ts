import { and, eq, sql } from "drizzle-orm";
import { db } from "@/lib/data/dal/db";
import { assessmentUsage, conversations, messages } from "@/lib/data/dal/schema";
import { dailyAssessmentLimit } from "@/lib/rate-limit";
import { UsageUnavailable } from "@/lib/assessment-usage";
import type { CreateMessageInput } from "@/lib/data/validation/chat";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function conversationTitle(content: string) {
  const text = content.trim().replace(/\s+/g, " ");
  const characters = Array.from(text);
  if (characters.length <= 64) return text || "Crop photo";
  const prefix = characters.slice(0, 63).join("");
  return (prefix.replace(/\s+\S*$/, "") || prefix) + "…";
}

// Charge the distinct prompt before storing its text, in the same transaction.
// reserveUsage uses the same lock and slot when analysis starts or retries.
export async function savePrompt(tx: Transaction, userId: string, input: CreateMessageInput) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${userId}, 0))`);
  const [usage] = await tx.select({ count: sql<number>`count(*)::int` })
    .from(assessmentUsage)
    .where(and(eq(assessmentUsage.userId, userId),
      sql`${assessmentUsage.createdAt} > now() - interval '24 hours'`));
  if (usage.count >= dailyAssessmentLimit()) throw new UsageUnavailable("limited");

  const { content, language, conversationId, crop } = input;
  const [conversation] = conversationId
    ? await tx.update(conversations).set({ crop, updatedAt: new Date() })
        .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId)))
        .returning()
    : await tx.insert(conversations).values({
        userId, crop, language, title: conversationTitle(content),
      }).returning();
  if (!conversation) throw new Error("Conversation not found or access denied");

  const [message] = await tx.insert(messages).values({
    conversationId: conversation.id, role: "user", status: "sent", content, language, crop,
  }).returning();
  await tx.insert(assessmentUsage).values({ userId, messageId: message.id });
  return { message, conversation };
}
