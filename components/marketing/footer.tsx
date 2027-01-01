import Link from "next/link";
import { ArrowUp, ArrowUpRight } from "lucide-react";
import { Brand } from "@/components/app/brand";
import { savedLink, siteLinks } from "./links";

export function Footer({ role, compact = false, chat = false }: { role?: string | null; compact?: boolean; chat?: boolean }) {
  // Rem follows the reader's text size, so large text on a small phone gives the chat this room too.
  return (
    <footer className={`dark shrink-0 bg-background text-foreground ${compact ? "pt-3" : ""} ${chat ? "[@media(max-height:30rem)]:hidden" : ""}`}>
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        {!compact && <FooterLinks role={role} />}
        <div className="relative flex items-center justify-center border-t pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-sm text-muted-foreground">
          <p className="flex min-h-11 items-center">© {new Date().getFullYear()} Vunata</p>
          {!compact && (
            <a href="#top" className="absolute right-0 inline-flex min-h-11 min-w-11 items-center justify-center gap-2 hover:text-primary">
              <span className="max-sm:sr-only">Back to top</span> <ArrowUp className="size-4" aria-hidden />
            </a>
          )}
        </div>
      </div>
    </footer>
  );
}

function FooterLinks({ role }: { role?: string | null }) {
  const saved = savedLink(role);
  return (
    <div className="grid gap-8 py-16 text-sm leading-6 text-muted-foreground sm:grid-cols-2 sm:text-[0.9375rem] lg:grid-cols-[1.2fr_1.2fr_1fr] lg:py-24 [&_a:hover]:text-primary [&_h2]:mb-3 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-foreground [&_a]:flex [&_a]:min-h-11 [&_a]:items-center">
      <div className="sm:col-span-2 lg:col-span-1">
        <Brand href="/" />
        <p className="mt-3 max-w-72">Crop health guidance in English, Yoruba, Hausa and Igbo.</p>
      </div>
      <nav aria-label="Explore">
        <h2>Explore</h2>
        <div className="grid grid-flow-col grid-rows-3 gap-x-3">
          {siteLinks.map(({ href, label }) => <Link key={href} href={href}>{label}</Link>)}
        </div>
      </nav>
      <section>
        <h2>Crop support</h2>
        <Link href="/chat" className="gap-2 font-semibold text-primary">
          Ask Vunata <ArrowUpRight className="size-4" aria-hidden />
        </Link>
        <Link href={saved.href}>{saved.label}</Link>
        {role && <Link href="/profile">My profile</Link>}
        <Link href="/terms">Terms of Use</Link>
        <Link href="/privacy">Privacy Policy</Link>
      </section>
    </div>
  );
}
