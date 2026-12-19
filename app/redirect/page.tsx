import { isStaff } from "@/lib/roles";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";

export default async function RedirectPage() {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    redirect("/login");
  }

  if (isStaff(session.user.role)) {
    redirect("/admin/dashboard");
  }

  if (session.user.role === "farmer") {
    redirect("/chat");
  }

  // Unknown role — no valid destination, send to login
  redirect("/login");
}
