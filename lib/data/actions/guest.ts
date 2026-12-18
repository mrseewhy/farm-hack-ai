"use server";

import { redirect, RedirectType } from "next/navigation";
import { randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { and, eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db, conversations, assessmentJobs } from "@/lib/data/dal";
import { assessmentUsage, guestPrompts } from "@/lib/data/dal/schema";
import { createMessageSchema } from "@/lib/data/validation/chat";
import { guestIp } from "@/lib/guest-ip";
import { guestCookie, guestOwner, guestReceipt } from "@/lib/data/guest";
import { savePrompt } from "@/lib/data/prompt";
import { storePhoto } from "@/lib/data/store-photo";
import { executeAssessment } from "@/lib/assessment-service";

export async function askGuest(form: FormData) {
  const request = await headers();
  if (await auth.api.getSession({ headers: request }) || await guestReceipt()) {
    return "used";
  }
  const ip = guestIp(request);
  if (!ip) return "unavailable";
  const file = form.get("file");
  const input = createMessageSchema.safeParse({
    conversationId: null, role: "user", content: form.get("content"),
    language: form.get("language"), crop: form.get("crop"),
  });
  if (!input.success || (!input.data.content.trim() && !file)) return "invalid";
  if (file !== null && (!(file instanceof File) || !file.size || file.size > 10 * 1024 * 1024)) {
    return "photo";
  }

  const token = randomBytes(32).toString("hex");
  const userId = guestOwner(token);
  // The unique IP reservation, prompt and usage slot commit together. A
  // competing tab cannot reach storage or the model even with a stale UI.
  const saved = await db.transaction(async tx => {
    const [slot] = await tx.insert(guestPrompts).values({ ip })
      .onConflictDoNothing().returning({ ip: guestPrompts.ip });
    if (!slot) return null;
    const result = await savePrompt(tx, userId, input.data);
    await tx.update(guestPrompts).set({ messageId: result.message.id })
      .where(eq(guestPrompts.ip, ip));
    return result;
  });
  if (!saved) return "used";
  const conversationId = saved.conversation.id;
  const messageId = saved.message.id;

  if (file) {
    const photo = await storePhoto(file, conversationId, messageId);
    if ("error" in photo) {
      // A failed upload never reached the provider. Release only our own slot.
      await db.transaction(async tx => {
        await tx.delete(guestPrompts).where(eq(guestPrompts.messageId, messageId));
        await tx.delete(assessmentUsage).where(eq(assessmentUsage.messageId, messageId));
        await tx.delete(conversations).where(eq(conversations.id, conversationId));
      });
      return "photo";
    }
  }

  (await cookies()).set(guestCookie, token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production",
    path: "/", maxAge: 24 * 60 * 60,
  });
  // Use the same safeguards, guidance, media, review and retry queue as a farmer.
  try {
    await executeAssessment({ userId, conversationId, messageId, language: input.data.language });
  } catch {
    console.error("Guest assessment could not finish");
  }
  redirect("/signup?from=chat", RedirectType.replace);
}

// Explicit continuation after signup/login. No client-supplied conversation ID.
export async function continueGuestChat() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (session?.user.role !== "farmer") return null;
  const receipt = await guestReceipt();
  if (!receipt) return null;
  const { owner } = receipt;
  const userId = session.user.id;
  const id = await db.transaction(async tx => {
    const [chat] = await tx.update(conversations).set({ userId })
      .where(and(eq(conversations.id, receipt.id), eq(conversations.userId, owner)))
      .returning({ id: conversations.id });
    if (!chat) return null;
    await tx.update(assessmentJobs).set({ userId })
      .where(and(eq(assessmentJobs.conversationId, chat.id), eq(assessmentJobs.userId, owner)));
    await tx.update(assessmentUsage).set({ userId }).where(eq(assessmentUsage.userId, owner));
    return chat.id;
  });
  (await cookies()).set(guestCookie, "", {
    path: "/", maxAge: 0, secure: process.env.NODE_ENV === "production", httpOnly: true,
  });
  return id;
}
