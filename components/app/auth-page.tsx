import { isStaff } from "@/lib/roles";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { AuthScreen } from "./auth-screen";

export async function AuthPage({ mode, fromChat }: { mode: "login" | "signup"; fromChat: boolean }) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (session) redirect(isStaff(session.user.role) ? "/admin/dashboard" : "/chat");
  return <AuthScreen mode={mode} fromChat={fromChat} />;
}
