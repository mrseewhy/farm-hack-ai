"use client";

import { useHydrated } from "@/lib/use-hydrated";
import { useState } from "react";
import { flushSync } from "react-dom";
import Link from "next/link";
import { isStaff } from "@/lib/roles";
import { authClient } from "@/lib/auth-client";
import { ArrowRight, LoaderCircle } from "lucide-react";
import { AccountPanel, PasswordField, field, submitButton } from "./account-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  languages,
  useDocumentLanguage,
  setPreferredLanguage,
  usePreferredLanguage,
  type Language,
} from "@/lib/preferences";
import { t } from "@/lib/i18n";

import { CONSENT_HEADER, CONSENT_POLICY_VERSION } from "@/lib/consent";

export function AuthScreen({ mode, fromChat }: { mode: "login" | "signup"; fromChat: boolean }) {
  const signup = mode === "signup";
  const [notice, setNotice] = useState("");
  const [progress, setProgress] = useState<"signingIn" | "pleaseWait" | "loadingDashboard" | "loadingChat" | null>(null);
  const busy = progress !== null;
  const [retryUser, setRetryUser] = useState<string | null>(null);
  const preferredLanguage = usePreferredLanguage();
  const language = preferredLanguage;
  useDocumentLanguage(language);
  const hydrated = useHydrated();

  const context = fromChat ? "?from=chat" : "";
  const switchHref = (signup ? "/login" : "/signup") + context;

  async function resumeChat(userId: string) {
    setProgress("loadingChat");
    try {
      const response = await fetch("/api/chat/resume", {
        method: "POST",
        headers: { "x-farmhack-user": userId },
      });
      if (!response.ok) throw new Error("Could not resume chat");
      const { id } = await response.json();
      // Drop the guest router cache before loading the private transcript.
      window.location.replace(id ? `/chat/${id}` : "/redirect");
    } catch {
      setRetryUser(userId);
      setProgress(null);
    }
  }

  if (retryUser) {
    return (
      <AccountPanel language={language} title={t("guestQuestionTitle", language)}>
        <p className="my-5" role="alert">{t("errorLoadConversation", language)}</p>
        <Button className={submitButton} disabled={busy} onClick={() => resumeChat(retryUser)}>
          {t(busy ? "pleaseWait" : "tryAgain", language)}
        </Button>
      </AccountPanel>
    );
  }

  return (
    <AccountPanel
      language={language}
      title={t(signup ? "createAccountLink" : "welcomeBack", language)}
      description={t(fromChat ? "resumeChat" : signup ? "signupSubtitle" : "loginSubtitle", language)}
    >
      <form method="post"
        className={signup ? "space-y-3" : "space-y-5"}
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy) return;
          setNotice("");
          setProgress(signup ? "pleaseWait" : "signingIn");
          const data = new FormData(event.currentTarget);
          const email = String(data.get("email") ?? "");
          const password = String(data.get("password") ?? "");
          try {
            const result = signup
              ? await authClient.signUp.email({
                  name: String(data.get("name") ?? ""),
                  email,
                  password,
                  preferredLanguage,
                  // The server hook rejects a signup without the current
                  // policy version, so account creation and consent are
                  // one atomic step.
                  fetchOptions: {
                    headers: {
                      [CONSENT_HEADER]: CONSENT_POLICY_VERSION,
                    },
                  },
                })
              : await authClient.signIn.email({ email, password });
            if (result.error) {
              setProgress(null);
              setNotice(
                t(signup ? "errorAuthGeneric" : "loginError", language)
              );
              return;
            }
            const { id, role } = result.data.user;
            if (fromChat && !isStaff(role)) return resumeChat(id);

            // Start a fresh document with the new cookie, bypassing any guest
            // prefetch. The destination still authorizes the session server-side.
            const staff = isStaff(role);
            if (!staff && role !== "farmer") {
              window.location.replace("/redirect");
              return;
            }
            // A document navigation can suspend queued React updates.
            flushSync(() => setProgress(staff ? "loadingDashboard" : "loadingChat"));
            window.location.replace(staff ? "/admin/dashboard" : "/chat");
          } catch {
            setNotice(t("errorConnection", language));
            setProgress(null);
          }
        }}
      >
        {signup && (
          <div className="grid items-end gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-2">
              <Label className="font-semibold" htmlFor="name">{t("fullName", language)}</Label>
              <Input
                id="name"
                className={field}
                name="name"
                placeholder={t("namePlaceholder", language)}
                autoComplete="name"
                required
              />
            </div>
            <div className="min-w-0 space-y-2">
              <Label className="font-semibold" htmlFor="language">
                {t("preferredLanguage", language)}
              </Label>
              <select
                id="language"
                name="language"
                value={preferredLanguage}
                onChange={(event) =>
                  setPreferredLanguage(event.target.value as Language)
                }
                className={field}
              >
                {languages.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
        <div className="min-w-0 space-y-2">
          <Label className="font-semibold" htmlFor="email">{t("emailAddress", language)}</Label>
          <Input
            id="email"
            className={field}
            name="email"
            type="email"
            placeholder={t("emailPlaceholder", language)}
            autoComplete="email"
            required
          />
        </div>
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <Label className="font-semibold" htmlFor="password">{t("password", language)}</Label>
            {!signup && (
              <Link className="text-sm font-semibold text-primary underline-offset-4 hover:underline" href={`/forgot-password${context}`}>
                {t("forgot", language)}
              </Link>
            )}
          </div>
          <PasswordField language={language} newPassword={signup} />
        </div>
        {signup && (
          <div className="flex items-start gap-3">
            <input
              id="consent"
              name="consent"
              type="checkbox"
              required
              className="mt-0.5 size-5 shrink-0 accent-primary"
            />
            <Label
              htmlFor="consent"
              className="block text-sm font-normal leading-5 text-pretty text-muted-foreground"
            >
              {t("consentAgree", language)}{" "}
              <a
                href="/privacy"
                target="_blank"
                rel="noreferrer"
                className="font-medium text-primary underline underline-offset-4"
              >
                {t("consentReadNotice", language)}
              </a>
            </Label>
          </div>
        )}
        {notice && (
          <p
            role="alert"
            className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive"
          >
            {notice}
          </p>
        )}
        <Button type="submit" disabled={!hydrated || busy} aria-busy={busy}
          className={`${submitButton} aria-busy:disabled:opacity-100`}>
          {progress && <LoaderCircle aria-hidden className="size-5 motion-safe:animate-spin" />}
          {progress ? t(progress, language) : t(signup ? "createAccountButton" : "signInButton", language)}
          {!busy && <ArrowRight aria-hidden className="size-4" />}
        </Button>
        <span role="status" className="sr-only">{progress && t(progress, language)}</span>
      </form>
      <p className="mt-5 text-center text-sm leading-6 text-balance text-muted-foreground">
        {t(signup ? "alreadyHaveAccount" : "newToFarmhack", language)}{" "}
        <Link className="font-semibold text-primary underline-offset-4 hover:underline" href={switchHref}>
          {t(signup ? "signInLink" : "createAccountLink", language)}
        </Link>
      </p>
      {fromChat && (
        <Link href="/chat" className="mt-2 flex min-h-11 items-center justify-center text-center text-sm font-semibold text-primary underline-offset-4 hover:underline">
          {t("backToChat", language)}
        </Link>
      )}
    </AccountPanel>
  );
}
