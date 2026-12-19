import { isStaff } from "@/lib/roles";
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

  if (!isStaff(session.user.role)) {
    if (session.user.role === "farmer") {
      redirect("/chat");
    }
    // Unknown role — no valid destination, send to login
    redirect("/login");
  }

  return <AdminWorkspace name={session.user.name} admin={session.user.role === "admin"}>{children}</AdminWorkspace>;
}
