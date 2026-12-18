import { AdminWorkspace } from "@/components/app/admin-shell";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    redirect("/login");
  }

  if (session.user.role !== "admin") {
    if (session.user.role === "farmer") {
      redirect("/chat");
    }
    // Unknown role — no valid destination, send to login
    redirect("/login");
  }

  return <AdminWorkspace name={session.user.name}>{children}</AdminWorkspace>;
}
