import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { Navigation } from "./navigation";
import { Footer } from "./footer";
export { PageHeader } from "./page-header";

export function contactDetails() {
  const email = process.env.FARMHACK_CONTACT_EMAIL?.trim() || undefined;
  const number = process.env.FARMHACK_WHATSAPP_NUMBER?.replace(/[+\s()-]/g, "");
  const whatsappUrl = number && /^[1-9]\d{6,14}$/.test(number)
    ? `https://wa.me/${number}` : undefined;
  return { email, whatsappUrl };
}

export async function Site({ children }: { children: React.ReactNode }) {
  const session = await auth.api.getSession({ headers: await headers() });
  const role = session?.user.role;
  return (
    <div id="top" className="flex page-shell flex-col [--radius:0.75rem]">
      <Navigation role={role} />
      <main id="main" className="flex-1 scroll-mt-24">{children}</main>
      <Footer role={role} />
    </div>
  );
}
