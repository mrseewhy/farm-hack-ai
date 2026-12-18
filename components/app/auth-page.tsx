import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getGuestChat } from "@/lib/data/guest";
import type { Language } from "@/lib/preferences";
import { AuthScreen } from "./auth-screen";
import { ChatScreen, type Message } from "./chat-screen";

export async function AuthPage({ mode, fromChat }: { mode: "login" | "signup"; fromChat: boolean }) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (session) redirect(session.user.role === "admin" ? "/admin/dashboard" : "/chat");
  if (!fromChat) return <AuthScreen mode={mode} />;

  // Only the private guest receipt can restore a conversation on either form.
  const guest = await getGuestChat();
  if (!("chat" in guest) || !guest.chat) redirect("/chat");
  const { chat } = guest;
  return (
    <AuthScreen mode={mode}>
      <ChatScreen
        guest="used"
        initialLanguage={chat.language as Language}
        initialConversation={{ ...chat, userId: "", messages: chat.messages as Message[] }}
      />
    </AuthScreen>
  );
}
