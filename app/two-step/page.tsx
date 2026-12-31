import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { TwoStepSetup } from "@/components/app/two-step-setup";
import { auth } from "@/lib/auth";
import { isTeam } from "@/lib/roles";

export const metadata = { title: "Two-step sign-in | Vunata", robots: { index: false } };

export default async function TwoStepPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  if (!isTeam(session.user.role)) redirect("/chat");
  return <TwoStepSetup on={session.user.twoFactorEnabled === true} />;
}
