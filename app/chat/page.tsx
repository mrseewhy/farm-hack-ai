import { isStaff } from "@/lib/roles";
import { retentionDaysFromEnv } from "@/lib/retention";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { acceptedPolicy } from "@/lib/data/consents";
import { getGuestChat } from "@/lib/data/guest";
import type { Language } from "@/lib/preferences";
import { ChatScreen, type Message } from "@/components/app/chat-screen";

export const metadata = { title: "Ask Vunata" };

export default async function ChatPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (isStaff(session?.user.role)) redirect("/admin/dashboard");
  if (session?.user.role === "farmer") {
    return <ChatScreen policyAccepted={await acceptedPolicy(session.user.id)} name={session.user.name} initialLanguage={session.user.preferredLanguage} />;
  }
  if (session) redirect("/login");

  const guest = await getGuestChat().catch(() => ({ state: "unavailable" } as const));
  if ("chat" in guest && guest.chat) {
    const { chat } = guest;
    return (
      <ChatScreen
        key={chat.id}
        guest="answered"
        initialLanguage={chat.language as Language}
        initialConversation={{ ...chat, userId: "", messages: chat.messages as Message[] }}
      />
    );
  }
  return <ChatScreen key={guest.state} guest={guest.state} guestRetentionDays={retentionDaysFromEnv().conversations} initialLanguage={null} />;
}
