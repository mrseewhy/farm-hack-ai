"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowLeft, ArrowUpRight, CircleAlert, CircleCheck, Download,
  HandHeart, History, Languages, LockKeyhole, ShieldCheck, type LucideIcon,
} from "lucide-react";
import { AccountAvatar } from "./account-avatar";
import { ProfileChoices } from "./profile-choices";
import { AccountLayout, PasswordField, accountCard, field } from "./account-panel";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useHydrated } from "@/lib/use-hydrated";
import {
  languages, useDocumentLanguage, setPreferredLanguage, type Language,
} from "@/lib/preferences";
import { authClient } from "@/lib/auth-client";
import { exportMyData } from "@/lib/data/actions/export";
import { t } from "@/lib/i18n";
import type { Choice } from "@/lib/consent";

type ProfileProps = {
  initialLanguage: Language | null | undefined;
  name: string;
  email: string;
  isAdmin: boolean;
  chatId: string | null;
  /** Farmers only. */
  consent: { accepted: boolean; choices: Choice[] } | null;
};

type Result = { error: boolean; message: string };

function Notice({ result, language }: { result: Result | null; language: Language }) {
  if (!result) return null;
  const Icon = result.error ? CircleAlert : CircleCheck;
  return (
    <p role={result.error ? "alert" : "status"}
      className={`mt-3 flex items-start gap-2 text-sm ${result.error ? "text-destructive" : "text-primary"}`}>
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      {t(result.message, language)}
    </p>
  );
}

function SettingTitle({ icon: Icon, title }: { icon: LucideIcon; title: string }) {
  return (
    <h2 className="flex items-center gap-2.5 text-xl leading-tight font-semibold tracking-tight text-[#103b29] dark:text-white">
      <Icon className="size-5 shrink-0 text-primary" aria-hidden />
      {title}
    </h2>
  );
}

const settingButton = "h-auto min-h-11 w-full gap-2 rounded-[10px] px-5 py-2.5 font-semibold whitespace-normal sm:w-auto";
const hint = "mt-2 text-sm leading-5 text-pretty text-muted-foreground";

export function ProfileScreen({ initialLanguage, name, email, isAdmin, chatId, consent }: ProfileProps) {
  const [language, setLanguage] = useState<Language>(initialLanguage ?? "English");
  useDocumentLanguage(language);
  const hydrated = useHydrated();
  const [languageNotice, setLanguageNotice] = useState<Result | null>(null);
  const [passwordNotice, setPasswordNotice] = useState<Result | null>(null);
  const [exportNotice, setExportNotice] = useState<Result | null>(null);
  const [savingLanguage, setSavingLanguage] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [passwordRevision, setPasswordRevision] = useState(0);
  const returnTo = isAdmin ? "/admin/dashboard" : chatId ? `/chat/${chatId}` : "/chat";

  async function changeLanguage(next: Language) {
    setSavingLanguage(true);
    setLanguageNotice(null);
    try {
      const result = await authClient.updateUser({ preferredLanguage: next });
      if (result.error) {
        setLanguageNotice({ error: true, message: "languageSaveError" });
        return;
      }
      setLanguage(next);
      setLanguageNotice({ error: false, message: "languageSaved" });
      try {
        setPreferredLanguage(next);
      } catch {
        // The account preference is saved even if this browser blocks local storage.
      }
    } catch {
      setLanguageNotice({ error: true, message: "errorConnection" });
    } finally {
      setSavingLanguage(false);
    }
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (changingPassword) return;
    const data = new FormData(event.currentTarget);
    setChangingPassword(true);
    setPasswordNotice(null);
    try {
      const result = await authClient.changePassword({
        currentPassword: String(data.get("currentPassword")),
        newPassword: String(data.get("newPassword")),
        revokeOtherSessions: true,
      });
      if (result.error) {
        setPasswordNotice({ error: true, message: "passwordChangeError" });
        return;
      }
      // Reset both the password values and their visibility toggles.
      setPasswordRevision(value => value + 1);
      setPasswordNotice({ error: false, message: "passwordChanged" });
    } catch {
      setPasswordNotice({ error: true, message: "errorConnection" });
    } finally {
      setChangingPassword(false);
    }
  }

  async function downloadData() {
    setExportBusy(true);
    setExportNotice(null);
    try {
      const data = await exportMyData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `vunata-export-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setExportNotice({ error: false, message: "exported" });
    } catch {
      setExportNotice({ error: true, message: "exportError" });
    } finally {
      setExportBusy(false);
    }
  }

  return (
    <AccountLayout wide>
      <div className="mx-auto grid w-full max-w-2xl flex-1 content-center items-center gap-6 px-4 pt-9 pb-28 sm:px-8 sm:pt-12 sm:pb-36 lg:max-w-7xl lg:grid-cols-[minmax(0,1fr)_minmax(0,1.32fr)] lg:gap-12 lg:py-16 xl:gap-16">
        <header className="min-w-0 lg:pb-[clamp(6rem,10vw,12rem)]">
          <Link href={returnTo} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary underline-offset-4 hover:underline">
            <ArrowLeft className="size-4" />
            {t(isAdmin ? "backToDashboard" : "backToChat", language)}
          </Link>
          <h1 className="mt-2 text-[clamp(2.15rem,4.2vw,3.75rem)] leading-[1.06] font-semibold tracking-[-0.045em] text-balance text-[#103b29] lg:mt-4 dark:text-white">
            {t("profileSettingsTitle", language)}
          </h1>
          <p className="mt-3 max-w-md leading-relaxed text-pretty text-[#375445] lg:text-lg dark:text-[#d4e9dc]">
            {t("manageHowYouUse", language)}
          </p>
          <div className="mt-5 flex items-center gap-4 lg:mt-8">
            <AccountAvatar name={name} large />
            <div className="min-w-0 wrap-anywhere">
              <p className="text-lg font-semibold tracking-tight">{name}</p>
              <p className="text-sm text-[#375445] dark:text-[#d4e9dc]">{email}</p>
            </div>
          </div>
          <Link href={isAdmin ? "/admin/activity?view=mine" : "/profile/activity"}
            className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl border bg-card px-4 text-sm font-semibold text-primary hover:bg-muted">
            <History className="size-4" aria-hidden />{t("myActivity", language)}
            <ArrowUpRight className="size-4" aria-hidden />
          </Link>
        </header>

        <div className={`min-w-0 divide-y ${accountCard}`}>
          <section className="pb-5 sm:pb-8">
            <div className="grid items-center gap-3 sm:grid-cols-[1fr_10rem] sm:gap-6">
              <div>
                <SettingTitle icon={Languages} title={t("languageTitle", language)} />
                <p className={hint} id="language-help">{t("languageChoice", language)}</p>
              </div>
              <Label className="sr-only" htmlFor="preferred-language">{t("preferredLanguage", language)}</Label>
              <select
                id="preferred-language"
                aria-describedby="language-help"
                disabled={!hydrated || savingLanguage}
                value={language}
                onChange={(event) => changeLanguage(event.target.value as Language)}
                className={field}
              >
                {languages.map(option => <option key={option}>{option}</option>)}
              </select>
            </div>
            <Notice result={languageNotice} language={language} />
          </section>

          <section className="py-6 sm:py-8">
            <SettingTitle icon={LockKeyhole} title={t("passwordSection", language)} />
            <p className={hint}>{t("passwordHint", language)}</p>
            <form method="post" className="mt-4 space-y-4" onSubmit={changePassword} onInput={() => setPasswordNotice(null)}>
              <div key={passwordRevision} className="grid gap-4 sm:grid-cols-2 sm:items-end">
                <div className="min-w-0 space-y-2">
                  <Label className="font-semibold" htmlFor="current-password">
                    {t("currentPassword", language)}
                  </Label>
                  <PasswordField language={language} id="current-password" name="currentPassword" newPassword={false} disabled={changingPassword} />
                </div>
                <div className="min-w-0 space-y-2">
                  <Label className="font-semibold" htmlFor="new-password">
                    {t("newPasswordPlaceholder", language)}
                  </Label>
                  <PasswordField language={language} id="new-password" name="newPassword" newPassword disabled={changingPassword} />
                </div>
              </div>
              <Button className={settingButton} type="submit" disabled={!hydrated || changingPassword}>
                {t(changingPassword ? "pleaseWait" : "changePasswordButton", language)}
              </Button>
              <Notice result={passwordNotice} language={language} />
            </form>
          </section>

          {isAdmin && (
            <section className="py-6 sm:py-8">
              <SettingTitle icon={ShieldCheck} title="Two-step sign-in" />
              <p className={hint}>You need a code from your phone each time you sign in. Keep your recovery codes somewhere safe.</p>
              <Link href="/two-step" className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline">
                Set up or get new recovery codes <ArrowUpRight className="size-4 shrink-0" aria-hidden />
              </Link>
            </section>
          )}

          {consent && (
            <section className="py-6 sm:py-8">
              <SettingTitle icon={HandHeart} title={t("choicesTitle", language)} />
              <ProfileChoices language={language} initial={consent.choices} policyAccepted={consent.accepted} />
            </section>
          )}

          <section className="pt-6 sm:pt-8">
            <SettingTitle icon={ShieldCheck} title={t("yourData", language)} />
            <p className={hint}>{t("dataInfo", language)}</p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-x-6 gap-y-1 sm:justify-start">
              <Button type="button" className={settingButton} variant="outline" disabled={!hydrated || exportBusy} onClick={downloadData}>
                <Download className="size-4" /> {t(exportBusy ? "pleaseWait" : "downloadData", language)}
              </Button>
              <Link href="/privacy" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline">
                {t("privacy", language)} <ArrowUpRight className="size-4 shrink-0" />
              </Link>
            </div>
            <Notice result={exportNotice} language={language} />
          </section>
        </div>
      </div>
    </AccountLayout>
  );
}
