import { isTeam } from "@/lib/roles";

export const siteLinks = [
  { href: "/", label: "Home" },
  { href: "/about", label: "About" },
  { href: "/partners", label: "Partners" },
  { href: "/how-it-works", label: "How it works" },
  { href: "/faqs", label: "FAQs" },
  { href: "/contact", label: "Contact" },
];

/**
 * Where "my things" are. Signed-out people get the ordinary sign-in page, which
 * never touches a guest chat in this browser. Only the links under a guest
 * answer (?from=chat) move that chat into an account.
 */
export function savedLink(role?: string | null) {
  if (isTeam(role)) return { href: "/admin/dashboard", label: "Dashboard" };
  return { href: role ? "/chat" : "/login", label: "Open saved chats" };
}
