import { isTeam } from "@/lib/roles";
import { retentionDaysFromEnv } from "@/lib/retention";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { acceptedPolicy } from "@/lib/data/consents";
import { answersPaused } from "@/lib/data/answer-pause";
import { publicChat } from "@/lib/data/public-chat";
import { getGuestChat } from "@/lib/data/guest";
import type { Language } from "@/lib/preferences";
import { ChatScreen } from "@/components/app/chat-screen";
import type { Message } from "@/components/app/chat-types";

export const metadata = { title: "Ask Vunata" };

export default async function ChatPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (isTeam(session?.user.role)) redirect("/admin/dashboard");
  if (session?.user.role === "farmer") {
    return <ChatScreen answersPaused={await answersPaused()} policyAccepted={await acceptedPolicy(session.user.id)} name={session.user.name} initialLanguage={session.user.preferredLanguage} />;
  }
  if (session) redirect("/login");

  const paused = await answersPaused().catch(() => false);
  const guest = await getGuestChat().catch(() => ({ state: "unavailable" } as const));
  if ("chat" in guest && guest.chat) {
    const { chat } = guest;
    const shown = publicChat(chat);
    return (
      <ChatScreen
        key={shown.id}
        guest="answered"
        guestClosesAt={guest.closesAt}
        answersPaused={paused}
        initialLanguage={chat.language as Language}
        initialConversation={{ ...shown, messages: shown.messages as Message[] }}
      />
    );
  }
  return <ChatScreen answersPaused={paused} key={guest.state} guest={guest.state} guestRetentionDays={retentionDaysFromEnv().conversations} initialLanguage={null} />;
}
