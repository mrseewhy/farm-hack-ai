"use client";

import { useRef, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { Brand } from "@/components/app/brand";
import { useHydrated } from "@/lib/use-hydrated";
import { ThemeToggle } from "@/components/app/theme-toggle";
import { savedLink, siteLinks } from "./links";

// People here are already signing in.
const withoutSaved = ["/login", "/join", "/two-step"];

export function Navigation({ showChatLink = true, role, showSaved = true, action }: {
  showChatLink?: boolean;
  role?: string | null;
  /** Off where the person is already looking at their own chats or workspace. */
  showSaved?: boolean;
  action?: React.ReactNode;
} = {}) {
  const hydrated = useHydrated();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const saved = showSaved && !withoutSaved.includes(pathname) ? savedLink(role) : null;
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <header
      className="sticky top-0 z-40 shrink-0 border-b bg-background/95 backdrop-blur-md"
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          setOpen(false);
          trigger.current?.focus();
        }
      }}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("a")) setOpen(false);
      }}
    >
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-4 focus:z-10 focus:bg-background focus:p-3">
        Skip to content
      </a>
      <div className="mx-auto flex h-17 max-w-7xl items-center justify-between gap-2 px-4 sm:px-8 lg:h-20">
        <div className="flex w-32 min-w-0 min-[365px]:w-36 sm:w-46">
          <Brand href="/" />
        </div>
        <nav aria-label="Main" className="hidden items-center gap-4 text-[0.9375rem] font-medium lg:flex xl:gap-8">
          {siteLinks.map(({ href, label }) => (
            <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined} className="flex min-h-11 items-center transition-colors hover:text-primary aria-[current=page]:text-primary aria-[current=page]:underline aria-[current=page]:decoration-2 aria-[current=page]:underline-offset-8">
              {label}
            </Link>
          ))}
        </nav>
        <div className="flex shrink-0 items-center gap-1 text-sm sm:gap-4">
          <div className="hidden items-center gap-4 lg:flex [&_button]:size-11">
            <ThemeToggle />
            {saved && (
              <Link href={saved.href} className="flex min-h-11 items-center text-[0.9375rem] font-semibold whitespace-nowrap text-primary underline-offset-4 hover:underline">
                {saved.label}
              </Link>
            )}
          </div>
          {action}
          {showChatLink && (
            <Link
              href="/chat"
              aria-label="Ask Vunata"
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-3 font-semibold text-primary-foreground transition-colors hover:bg-primary/90 sm:px-5"
            >
              <span className="sm:hidden">Ask AI</span>
              <span className="hidden sm:inline">Ask Vunata</span>
              <ArrowUpRight aria-hidden className="size-4" />
            </Link>
          )}
          <button
            type="button"
            ref={trigger}
            disabled={!hydrated}
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            aria-controls="mobile-navigation"
            className="flex size-11 items-center justify-center lg:hidden"
            onClick={() => setOpen(!open)}
          >
            {open ? <X /> : <Menu />}
          </button>
        </div>
      </div>
      {open && (
        <div className="fixed inset-x-0 top-full h-dvh bg-black/20 lg:hidden" aria-hidden onClick={() => setOpen(false)} />
      )}
      <nav
        id="mobile-navigation"
        hidden={!open}
        aria-label="Mobile"
        className="absolute inset-x-0 top-full max-h-[calc(100dvh-4.5rem)] overflow-auto border-y bg-background px-5 py-3 shadow-lg lg:hidden"
      >
        {siteLinks.map(({ href, label }) => (
          <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined} className="flex min-h-13 items-center justify-between border-b font-medium hover:text-primary aria-[current=page]:text-primary aria-[current=page]:underline aria-[current=page]:decoration-2 aria-[current=page]:underline-offset-8">
            {label}
            <ArrowUpRight className="size-4 text-primary" aria-hidden />
          </Link>
        ))}
        {saved && (
          <Link href={saved.href} className="flex min-h-13 items-center justify-between border-b font-semibold text-primary">
            {saved.label}
            <ArrowUpRight className="size-4" aria-hidden />
          </Link>
        )}
        <div className="flex items-center justify-between pt-3 [&_button]:size-11">
          <span className="text-sm text-muted-foreground">Theme</span>
          <ThemeToggle />
        </div>
      </nav>
    </header>
  );
}
