import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getGuestChat, guestReceipt } from "@/lib/data/guest";
import { ChatScreen } from "@/components/app/chat-screen";

export const metadata = { title: "Ask FarmHack AI" };

export default async function ChatPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (session?.user.role === "admin") redirect("/admin/dashboard");
  if (session?.user.role === "farmer") {
    return <ChatScreen canContinueGuest={!!(await guestReceipt())} initialLanguage={session.user.preferredLanguage} />;
  }
  if (session) redirect("/login");

  const guest = await getGuestChat().catch(() => ({ state: "unavailable" } as const));
  if ("chat" in guest && guest.chat) redirect("/signup?from=chat");
  return <ChatScreen key={guest.state} guest={guest.state} initialLanguage={null} />;
}
