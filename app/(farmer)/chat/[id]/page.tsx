import { isTeam } from "@/lib/roles";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { answersPaused } from "@/lib/data/answer-pause";
import { acceptedPolicy } from "@/lib/data/consents";
import { getConversation } from "@/lib/data/actions";
import { ChatScreen } from "@/components/app/chat-screen";
import type { Message } from "@/components/app/chat-screen";

export default async function SavedChatPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session) redirect("/login");
  if (isTeam(session.user.role)) redirect("/admin/dashboard");

  const conversation = await getConversation(id);

  if (!conversation) {
    redirect("/chat");
  }

  return <ChatScreen
    key={conversation.id}
    answersPaused={await answersPaused()}
    policyAccepted={await acceptedPolicy(session.user.id)}
    name={session.user.name} initialLanguage={session.user.preferredLanguage}
    conversationId={conversation.id}
    initialConversation={{ ...conversation, messages: conversation.messages as Message[] }}
  />;
}
