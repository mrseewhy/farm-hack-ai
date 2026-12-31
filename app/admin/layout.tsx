import { isTeam } from "@/lib/roles";
import { AdminWorkspace } from "@/components/app/admin-shell";
import { redirect } from "next/navigation";
import { getRequestSession } from "@/lib/request-session";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getRequestSession();

  if (!session) {
    redirect("/login");
  }

  if (!isTeam(session.user.role)) {
    if (session.user.role === "farmer") {
      redirect("/chat");
    }
    // Unknown role — no valid destination, send to login
    redirect("/login");
  }

  if (!session.user.twoFactorEnabled) redirect("/two-step");

  return <AdminWorkspace name={session.user.name} role={session.user.role}>{children}</AdminWorkspace>;
}
