"use server";

import { redirect, RedirectType } from "next/navigation";
import { randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { and, eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db, messages } from "@/lib/data/dal";
import { guestSlots } from "@/lib/data/dal/schema";
import { countRefusal, takeGuestSlot } from "@/lib/data/guest-limit";
import { guestKey } from "@/lib/guest-limit";
import { createMessageSchema } from "@/lib/data/validation/chat";
import { guestIp } from "@/lib/guest-ip";
import { forgetGuest, getGuestChat, guestCookie, guestOwner, guestReceipt, hasAsked } from "@/lib/data/guest";
import { continueWithoutPhoto, removeUnsent, savePrompt } from "@/lib/data/prompt";
import { answersPaused } from "@/lib/data/answer-pause";
import { deleteChat } from "@/lib/data/delete-chat";
import { storePhoto } from "@/lib/data/store-photo";
import { GUEST_ACCESS_HOURS } from "@/lib/jobs";
import { executeAssessment, retryNow } from "@/lib/assessment-service";

const receiptPattern = /^[a-f0-9]{64}$/;

/**
 * Give this browser its private receipt before it sends anything. If the reply
 * to the question is then lost, the browser can still open its own chat.
 */
export async function prepareGuest() {
  const jar = await cookies();
  // Keep one that is already here. Another tab may be using it right now.
  const held = jar.get(guestCookie)?.value;
  jar.set(guestCookie, held && receiptPattern.test(held) ? held : randomBytes(32).toString("hex"), {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production",
    path: "/", maxAge: GUEST_ACCESS_HOURS * 60 * 60,
  });
}

export async function askGuest(form: FormData) {
  const request = await headers();
  if (await auth.api.getSession({ headers: request })) return "used";
  // Already saved by an earlier press of Send.
  if (await guestReceipt()) return "saved";
  if (await hasAsked()) return "used";
  const token = (await cookies()).get(guestCookie)?.value;
  if (!token || !receiptPattern.test(token)) return "unavailable";
  const ip = guestIp(request);
  const key = ip && guestKey(ip);
  if (!key) return "unavailable";
  const file = form.get("file");
  const input = createMessageSchema.safeParse({
    conversationId: null, role: "user", content: form.get("content"),
    language: form.get("language"), crop: form.get("crop"), awaitingPhoto: Boolean(file),
  });
  if (!input.success || (!input.data.content.trim() && !file)) return "invalid";
  if (file !== null && (!(file instanceof File) || !file.size || file.size > 10 * 1024 * 1024)) {
    return "photo";
  }

  // Before the reservation, so a pause never uses up the one guest question.
  if (await answersPaused()) return "paused";

  const userId = guestOwner(token);
  // The place, prompt and usage slot commit together, so a stale page cannot
  // reach storage or the model once a limit is reached.
  const saved = await db.transaction(async tx => {
    const slot = await takeGuestSlot(tx, key);
    if ("refused" in slot) return slot;
    const result = await savePrompt(tx, userId, input.data);
    await tx.update(guestSlots).set({ messageId: result.message.id }).where(eq(guestSlots.id, slot.id));
    return result;
  });
  if ("refused" in saved) return saved.refused;
  const conversationId = saved.conversation.id;
  const messageId = saved.message.id;

  if (file) {
    const photo = await storePhoto(file, conversationId, messageId);
    if ("error" in photo) {
      // A failed upload never reached the provider. Release only our own slot.
      await releaseGuest(userId, conversationId, messageId);
      return "photo";
    }
  }

  // Use the same safeguards, guidance, media, review and retry queue as a farmer.
  try {
    await executeAssessment({ userId, conversationId, messageId, language: input.data.language });
  } catch {
    console.error("Guest assessment could not finish");
  }
  redirect("/chat", RedirectType.replace);
}

/** Try this browser's own waiting question again. The private receipt decides which chat. */
export async function retryGuest(): Promise<"done" | "failed" | "wait"> {
  const receipt = await guestReceipt();
  if (!receipt) return "done";
  const outcome = await retryNow(receipt.id);
  return outcome === "succeeded" || outcome === "paused" ? "done" : outcome === "busy" ? "wait" : "failed";
}

async function releaseGuest(owner: string, conversationId: number, messageId: number) {
  await db.transaction(async (tx) => {
    // Before the message goes, because removing it clears this link.
    await tx.delete(guestSlots).where(eq(guestSlots.messageId, messageId));
    const { success } = await removeUnsent(tx, owner, conversationId, messageId);
    if (!success) tx.rollback();
  });
}

/** This browser's own question whose photo did not arrive, if there is one. */
async function unsentGuest() {
  const receipt = await guestReceipt();
  if (!receipt) return null;
  const [message] = await db.select({ id: messages.id }).from(messages)
    .where(and(eq(messages.conversationId, receipt.id), eq(messages.awaitingPhoto, true)));
  return message ? { ...receipt, messageId: message.id } : null;
}

export async function guestWithoutPhoto() {
  const unsent = await unsentGuest();
  if (unsent && await db.transaction((tx) => continueWithoutPhoto(tx, unsent.owner, unsent.id, unsent.messageId))) {
    await retryNow(unsent.id);
  }
}

/** Nothing was sent to the AI, so the guest gets their one question back. */
export async function guestStartAgain() {
  const unsent = await unsentGuest();
  if (unsent) await releaseGuest(unsent.owner, unsent.id, unsent.messageId);
}

/** Forget the chat in this browser. It stays on the server, and nobody can reopen it. */
export async function closeGuest() {
  const receipt = await guestReceipt();
  await forgetGuest(receipt?.createdAt);
}

/** Count a guest who was turned away. The page asks once, and the server decides why. */
export async function noteRefusal() {
  const { state } = await getGuestChat();
  if (state === "network" || state === "full" || (state === "used" && !await guestReceipt())) await countRefusal(state);
}

/** Delete this browser's own guest chat. Its place stays taken, so this does not give another question. */
export async function deleteGuest(): Promise<boolean> {
  const receipt = await guestReceipt();
  if (receipt && !await deleteChat(receipt.owner, receipt.id)) return false;
  await forgetGuest(receipt?.createdAt);
  return true;
}
