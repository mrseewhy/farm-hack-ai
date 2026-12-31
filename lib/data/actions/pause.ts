"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/data/dal";
import { pauseAnswers, resumeAnswers } from "@/lib/data/answer-pause";
import { getRequestSession } from "@/lib/request-session";
import { staffReady } from "@/lib/roles";

const note = z.string().trim().min(5).max(1000);
const refused = { error: "You can’t do that with this account." };
const short = { error: "Write at least a few words." };

/** Any manager or administrator can stop new AI answers at once. */
export async function pauseAiAnswers(reason: string): Promise<{ error?: string }> {
  const session = await getRequestSession();
  if (!session?.user || !staffReady(session.user)) return refused;
  const parsed = note.safeParse(reason);
  if (!parsed.success) return short;
  await db.transaction((tx) => pauseAnswers(tx, session.user.id, parsed.data));
  revalidatePath("/admin/dashboard");
  return {};
}

/** Only an administrator can start them again. */
export async function resumeAiAnswers(id: number, text: string): Promise<{ error?: string }> {
  const session = await getRequestSession();
  if (!session?.user || !staffReady(session.user) || session.user.role !== "admin") return refused;
  const parsed = note.safeParse(text);
  if (!parsed.success) return short;
  if (!z.number().int().positive().safeParse(id).success) return refused;
  const done = await db.transaction((tx) => resumeAnswers(tx, session.user.id, id, parsed.data));
  revalidatePath("/admin/dashboard");
  return done ? {} : { error: "This pause has changed. Refresh the page and check again." };
}
