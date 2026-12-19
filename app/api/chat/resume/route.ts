import { recordActivity } from "@/lib/data/activity";
import { cookies } from "next/headers";
import { and, eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db, conversations, assessmentJobs } from "@/lib/data/dal";
import { assessmentUsage } from "@/lib/data/dal/schema";
import { guestCookie, guestReceipt } from "@/lib/data/guest";

// Only a completed, same-origin chat sign-in should move a conversation.
// The session and private receipt determine ownership, never an IP or URL.
export async function POST(request: Request) {
  const signedInUser = request.headers.get("x-farmhack-user");
  if (!signedInUser || request.headers.get("sec-fetch-site") === "cross-site") {
    return new Response(null, { status: 403 });
  }
  const session = await auth.api.getSession({ headers: request.headers });
  if (session?.user.role !== "farmer" || session.user.id !== signedInUser) {
    return Response.json({ id: null });
  }
  const receipt = await guestReceipt();
  if (!receipt) return Response.json({ id: null });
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
    await recordActivity(tx, userId, "guest_saved", chat.id);
    return chat.id;
  });
  (await cookies()).set(guestCookie, "", {
    path: "/", maxAge: 0, secure: process.env.NODE_ENV === "production", httpOnly: true,
  });
  return Response.json({ id });
}
