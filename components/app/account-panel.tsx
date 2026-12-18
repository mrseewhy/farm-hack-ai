"use client";

import { useState } from "react";
import { Eye, EyeOff, Sprout } from "lucide-react";
import { CompactLayout } from "@/components/marketing/compact-layout";
import { Farmland } from "@/components/marketing/farmland";
import { Input } from "@/components/ui/input";
import { t } from "@/lib/i18n";
import type { Language } from "@/lib/preferences";

export const field = "h-11 w-full min-w-0 rounded-[10px] border border-input bg-background px-3 text-base outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20 md:text-[0.9375rem] dark:bg-background";
export const submitButton = "min-h-12 w-full gap-2 rounded-[10px] text-base font-semibold hover:bg-primary/90";

export const accountCard = "rounded-3xl border border-black/5 bg-card p-5 shadow-[0_16px_48px_-18px_rgba(15,50,29,0.2)] sm:p-8 dark:border-white/10";

export function AccountLayout({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <CompactLayout>
      <main id="main" className="relative isolate flex flex-1 flex-col bg-[#e9f3e4] dark:bg-[#123526]">
        <div className="pointer-events-none absolute inset-x-0 bottom-0 -z-10">
          <Farmland behindForm={wide ? "wide" : true} />
        </div>
        {children}
      </main>
    </CompactLayout>
  );
}

export function AccountPanel({ language, title, description, children }: {
  language: Language;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <AccountLayout>
      <div className="mx-auto grid w-full max-w-7xl flex-1 items-center gap-8 px-4 pt-6 pb-16 sm:px-8 sm:pb-24 lg:grid-cols-[1fr_29rem] lg:gap-14 lg:py-6 xl:gap-20 xl:pr-16">
        <div className="hidden max-w-xl pb-[clamp(6rem,10vw,12rem)] lg:block">
          <p className="mb-5 flex items-center gap-2 font-semibold text-primary">
            <Sprout className="size-5" aria-hidden /> {t("heroFooter", language)}
          </p>
          <p className="text-[clamp(2.75rem,4.3vw,3.75rem)] leading-[1.05] font-semibold tracking-[-0.045em] text-balance text-[#103b29] [&:lang(en)]:font-heading dark:text-white">
            {t("heroTitle", language)}
          </p>
          <p className="mt-5 max-w-md text-lg leading-relaxed text-pretty text-[#375445] dark:text-[#d4e9dc]">
            {t("heroSubtitle", language)}
          </p>
        </div>
        <section id="account" aria-labelledby="account-title" className={`mx-auto w-full max-w-[29rem] min-w-0 scroll-mt-24 ${accountCard}`}>
          <h1 id="account-title" className="text-3xl leading-tight font-semibold tracking-[-0.04em] text-balance text-[#103b29] sm:text-4xl dark:text-white">
            {title}
          </h1>
          {description && <p className="mt-2 mb-6 text-[0.9375rem] leading-6 text-pretty text-muted-foreground">{description}</p>}
          {children}
        </section>
      </div>
    </AccountLayout>
  );
}

export function PasswordField({ language, newPassword, disabled, id = "password", name = "password" }: {
  id?: string;
  name?: string;
  language: Language;
  newPassword: boolean;
  disabled?: boolean;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input
        id={id}
        name={name}
        type={show ? "text" : "password"}
        placeholder={t(newPassword ? "passwordMinimum" : "passwordPlaceholder", language)}
        autoComplete={newPassword ? "new-password" : "current-password"}
        minLength={name === "currentPassword" ? undefined : 8}
        required
        disabled={disabled}
        className={`${field} pr-12`}
      />
      <button
        type="button"
        onClick={() => setShow(!show)}
        disabled={disabled}
        className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-[10px] text-muted-foreground hover:text-primary"
        aria-controls={id}
        aria-label={t(show ? "hidePassword" : "showPassword", language)}
      >
        {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}
