"use client";

import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import Link, { useLinkStatus } from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChartNoAxesColumn, LoaderCircle, History, UsersRound, ShieldCheck, Activity, BookOpen, ClipboardCheck, LayoutDashboard, Mail, LogOut, PanelLeft, Settings } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { useHydrated } from "@/lib/use-hydrated";
import { isReviewer } from "@/lib/roles";
import { AccountAvatar } from "./account-avatar";
import { CompactLayout } from "@/components/marketing/compact-layout";
import { Farmland } from "@/components/marketing/farmland";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

const links = [
  { label: "Dashboard", href: "/admin/dashboard", icon: LayoutDashboard },
  { label: "Farmers", href: "/admin/farmers", icon: UsersRound },
  { label: "Admins", href: "/admin/admins", icon: ShieldCheck },
  { label: "Activity", href: "/admin/activity", icon: History },
  { label: "Enquiries", href: "/admin/enquiries", icon: Mail },
  { label: "Review queue", href: "/admin/dashboard#review-queue", icon: ClipboardCheck },
  { label: "Crop guidance", href: "/admin/guidance", icon: BookOpen },
  { label: "Results", href: "/admin/results", icon: ChartNoAxesColumn },
  { label: "AI health", href: "/admin/dashboard#ai-health", icon: Activity },
];

// Next uses pushState for fragment links, which does not emit hashchange.
function subscribeToLocation(update: () => void) {
  const navigation = (window as Window & { navigation?: EventTarget }).navigation;
  // The router writes history during its insertion effect. Notify after that commit.
  const onEntryChange = () => queueMicrotask(update);
  navigation?.addEventListener("currententrychange", onEntryChange);
  window.addEventListener("popstate", update);
  window.addEventListener("hashchange", update);
  return () => {
    navigation?.removeEventListener("currententrychange", onEntryChange);
    window.removeEventListener("popstate", update);
    window.removeEventListener("hashchange", update);
  };
}

function NavigationProgress() {
  const { pending } = useLinkStatus();
  return pending ? (
    <span role="status" className="ml-auto">
      <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden />
      <span className="sr-only">Loading…</span>
    </span>
  ) : null;
}

function AdminNavigation({ name, role, onNavigate }: { name: string; role: string; onNavigate?: () => void }) {
  const path = usePathname();
  const hash = useSyncExternalStore(subscribeToLocation, () => window.location.hash, () => "");
  const section = path === "/admin/dashboard" && (hash === "#review-queue" || hash === "#ai-health");
  const current = path.startsWith("/admin/review/") ? isReviewer(role) ? "/admin/dashboard" : "/admin/dashboard#review-queue" : section ? path + hash : path;
  const router = useRouter();
  const hydrated = useHydrated();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function signOut() {
    setBusy(true);
    setFailed(false);
    try {
      const result = await authClient.signOut();
      if (result.error) throw new Error("Sign out failed");
      router.replace("/login");
      router.refresh();
    } catch {
      setBusy(false);
      setFailed(true);
    }
  }

  return (
    <div className="flex min-h-full flex-col p-4 text-sm">
      <p className="px-3 pt-2 pb-5 font-semibold text-primary">Vunata / Admin</p>
      <nav aria-label="Admin navigation" className="flex-1 space-y-0.5 pb-4">
        {links.filter(({ href }) => isReviewer(role) ? href === "/admin/dashboard" : role === "admin" || href !== "/admin/admins").map(({ label, href, icon: Icon }) => {
          return (
            <Link key={href} href={href} aria-label={label} onClick={onNavigate}
              aria-current={current === href ? (href.includes("#") ? "location" : "page") : undefined}
              className="flex min-h-11 items-center gap-3 rounded-xl px-3 font-medium hover:bg-accent aria-[current]:bg-muted aria-[current]:font-semibold aria-[current]:text-primary">
              <Icon className="size-[1.125rem]" aria-hidden /> {label}
              <NavigationProgress />
            </Link>
          );
        })}
      </nav>
      <div className="border-t pt-3">
        <Link href="/profile" aria-label="Profile & settings" onClick={onNavigate}
          className="flex items-center gap-2.5 rounded-xl p-2 hover:bg-accent">
          <AccountAvatar name={name} />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">{name}</span>
            <span className="block text-xs leading-5 text-muted-foreground">Profile & settings</span>
          </span>
          <Settings className="size-4 text-muted-foreground" aria-hidden />
          <NavigationProgress />
        </Link>
        <Button variant="ghost" className="mt-1 h-11 w-full justify-start gap-3 rounded-xl px-3" disabled={!hydrated || busy} onClick={signOut}>
          <LogOut /> {busy ? "Signing out…" : "Sign out"}
        </Button>
        {failed && <p className="px-3 text-destructive" role="alert">Couldn’t sign out. Try again.</p>}
      </div>
    </div>
  );
}

export function AdminWorkspace({ children, name, role }: { role: string; children: React.ReactNode; name: string }) {
  const hydrated = useHydrated();
  const [open, setOpen] = useState(false);
  const drawer = (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger render={<Button variant="outline" disabled={!hydrated} className="h-11 gap-2 lg:hidden" aria-label="Open admin navigation" />}>
        <PanelLeft /> Admin
      </SheetTrigger>
      <SheetContent side="left" className="overflow-y-auto bg-card p-0 [--radius:0.75rem] data-[side=left]:w-[min(90vw,20rem)] [&_[data-slot=sheet-close]]:size-10">
        <SheetTitle className="sr-only">Admin navigation</SheetTitle>
        <AdminNavigation name={name} role={role} onNavigate={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );

  return (
    <CompactLayout showChatLink={false} navigationAction={drawer}>
      <div className="flex flex-1 bg-sidebar">
        <div className="mx-auto flex w-full max-w-7xl gap-6 px-4 py-7 sm:px-8 sm:py-10">
          <aside className="sticky top-26 hidden h-[min(48rem,calc(100dvh-8rem))] w-64 shrink-0 overflow-y-auto rounded-3xl border bg-card shadow-sm lg:block">
            <AdminNavigation name={name} role={role} />
          </aside>
          <main id="main" className="min-w-0 flex-1 wrap-anywhere">{children}</main>
        </div>
      </div>
    </CompactLayout>
  );
}

export function AdminShell({ children, title, subtitle }: {
  children: React.ReactNode;
  title: string;
  subtitle: string;
}) {
  const path = usePathname();
  useLayoutEffect(() => {
    // The router can try to scroll while the dashboard fallback is still
    // showing. Resolve the section once the real content has mounted.
    const { hash } = window.location;
    if (path !== "/admin/dashboard" || (hash !== "#review-queue" && hash !== "#ai-health")) return;
    const frame = requestAnimationFrame(() => {
      if (window.location.hash === hash) document.getElementById(hash.slice(1))?.scrollIntoView();
    });
    return () => cancelAnimationFrame(frame);
  }, [path]);

  return (
    <>
      <header className="relative isolate mb-6 overflow-hidden rounded-3xl field-sky px-5 pt-7 pb-20 sm:px-8 sm:py-9">
        <div className="absolute inset-x-0 bottom-0 -z-10 sm:left-1/2 sm:mask-l-from-75% sm:mask-l-to-100% [&_svg]:min-w-[125%] max-sm:[&_svg]:max-h-16">
          <Farmland />
        </div>
        <h1 className="text-[clamp(2rem,4vw,3rem)] leading-[1.06] font-semibold tracking-[-0.045em] text-[#103b29] dark:text-white">{title}</h1>
        <p className="mt-2 leading-relaxed text-pretty text-[#375445] sm:w-[53%] dark:text-[#d4e9dc]">{subtitle}</p>
      </header>
      {children}
    </>
  );
}
