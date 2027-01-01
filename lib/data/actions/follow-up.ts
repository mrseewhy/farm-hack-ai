"use server";

import { redirect } from "next/navigation";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/data/dal";
import { cropChecks, followUps } from "@/lib/data/dal/schema";
import { recordActivity } from "@/lib/data/activity";
import { saveReport } from "@/lib/data/answer-reports";
import { ownMessage } from "@/lib/data/public-chat";
import { parseInput } from "@/lib/errors";
import { CHECK, helpfulToOutcome } from "@/lib/follow-up";
import { getRequestSession } from "@/lib/request-session";
import { hiddenReply } from "@/lib/review-policy";

/** An answer in one of this farmer's own chats that is still shown to them. Very old ones have no assessment linked. */
async function ownAnswer(message: string) {
  const session = await getRequestSession();
  if (!session?.user) redirect("/login");
  const own = await ownMessage(session.user.id, message);
  const { rows: [answer] } = await db.execute<{ id: number | null; question: number | null }>(sql`
    select a.id, a.message_id as question from messages left join assessments a on a.assistant_message_id = messages.id
    where messages.id = ${own?.messageId ?? null} and messages.role = 'assistant' and not ${hiddenReply}`);
  if (!own || !answer) throw new Error("Message not found");
  return { user: session.user.id, ...own, answer: answer.id, question: answer.question };
}

const followUpSchema = z.object({
  // Optional, so nobody has to write before saying the advice did not help.
  farmerObservation: z.string().trim().max(2000),
  helpful: z.enum(["yes", "no", "unsure"]),
});

/** Was this answer useful? Asked straight away, and says nothing about the crop. */
export async function recordFollowUp(input: { messageId: string; farmerObservation: string; helpful: string }) {
  const { farmerObservation, helpful } = parseInput(followUpSchema, input, "Could not save your feedback. Please try again.");
  const own = await ownAnswer(input.messageId);
  await db.transaction(async (tx) => {
    await tx.insert(followUps).values({
      conversationId: own.conversationId, messageId: own.messageId, farmerObservation, helpful, outcome: helpfulToOutcome(helpful),
    });
    await tx.execute(sql`update question_metrics set helpful = ${helpful} where message_id = ${own.question}`);
    if (helpful === "no") {
      await saveReport(tx, own.user, { messageId: own.messageId, reason: null, details: farmerObservation.slice(0, 1000) }, "feedback");
    }
    await recordActivity(tx, own.user, "feedback", own.conversationId);
  });
}

const checkSchema = z.object({
  action: z.enum(CHECK.action), change: z.enum(CHECK.change), visit: z.enum(CHECK.visit),
  note: z.string().trim().max(1000),
});

/** How the crop did some days later. The first reply is kept. A crop that got worse goes to staff as urgent. */
export async function recordCropCheck(message: string, input: z.input<typeof checkSchema>) {
  const check = parseInput(checkSchema, input, "Could not save your feedback. Please try again.");
  const own = await ownAnswer(message);
  const { answer } = own;
  if (!answer) throw new Error("Message not found");
  await db.transaction(async (tx) => {
    const saved = await tx.insert(cropChecks).values({ assessmentId: answer, ...check }).onConflictDoNothing().returning({ id: cropChecks.assessmentId });
    if (!saved.length) return;
    await tx.execute(sql`update question_metrics set action = ${check.action}, change = ${check.change}, visit = ${check.visit} where message_id = ${own.question}`);
    if (check.change === "worse") await saveReport(tx, own.user, { messageId: own.messageId, reason: "worse", details: check.note }, "check");
    await recordActivity(tx, own.user, "feedback", own.conversationId);
  });
}
