import { getRequestSession } from "@/lib/request-session";

/**
 * For the small reads an open chat makes in the background. They are plain GET
 * requests, so leaving the page can cancel them, and none of them changes anything.
 */
const headers = { "cache-control": "private, no-store" };
export const reply = (body: unknown, status = 200) => Response.json(body, { status, headers });

/** The signed-in farmer, or null. Staff have no chats of their own. */
export async function chatFarmer(): Promise<string | null> {
  const session = await getRequestSession();
  return session?.user.role === "farmer" ? session.user.id : null;
}
