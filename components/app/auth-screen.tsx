"use client";

import { useHydrated } from "@/lib/use-hydrated";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { CompactLayout } from "@/components/marketing/compact-layout";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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

export function AuthScreen({ mode, children }: { mode: "login" | "signup"; children?: React.ReactNode }) {
  const signup = mode === "signup";
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const preferredLanguage = usePreferredLanguage();
  const language = preferredLanguage;
  useDocumentLanguage(language);
  const hydrated = useHydrated();

  return (
    <CompactLayout>
      <main id="main" className={children
        ? "mx-auto grid w-full max-w-7xl flex-1 items-start gap-8 px-4 py-8 sm:px-8 lg:grid-cols-[1fr_26rem] lg:gap-16"
        : "mx-auto grid w-full max-w-7xl flex-1 items-center gap-12 px-5 py-8 lg:grid-cols-2 lg:px-8"}>
        {children ? (
          <section className="mx-auto w-full min-w-0 max-w-3xl">
            <h1 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
              {t(signup ? "guestGate" : "loginSubtitle", language)}
            </h1>
            <div className="mt-2 flex items-center gap-5 text-sm font-semibold text-primary lg:hidden">
              <a href="#account" className="py-3 underline underline-offset-4">
                {t(signup ? "createAccount" : "signIn", language)}
              </a>
              <Link href={signup ? "/login?from=chat#account" : "/signup?from=chat#account"} className="py-3">
                {t(signup ? "signIn" : "createAccount", language)}
              </Link>
            </div>
            <div className="mt-4 sm:mt-6">{children}</div>
          </section>
        ) : (
          <section className="hidden max-w-lg lg:block">
            <p className="mb-3 text-sm font-semibold uppercase tracking-[0.18em] text-primary">
              {t("heroEyebrow", language)}
            </p>
            <h1 className="text-balance text-5xl font-semibold leading-tight tracking-tight">
              {t("heroTitle", language)}
            </h1>
            <p className="mt-5 text-lg leading-relaxed text-muted-foreground">
              {t("heroSubtitle", language)}
            </p>
            <div className="mt-10 flex items-center gap-3 text-sm text-muted-foreground">
              <span className="h-px w-10 bg-primary" />
              {t("heroFooter", language)}
            </div>
          </section>
        )}
        <Card id="account" className="mx-auto w-full min-w-0 scroll-mt-24 max-w-md border-border/80 bg-card shadow-[0_24px_80px_-48px_rgba(15,50,29,.3)]">
          <CardContent className="px-5 py-6 sm:p-8">
            <div className="mb-7">
              <p className="mb-2 text-sm font-medium text-primary">
                {signup
                  ? t("createFarmerAccount", language)
                  : t("welcomeBack", language)}
              </p>
              <h2 className="text-3xl font-semibold tracking-tight">
                {signup ? t("getStarted", language) : t("signIn", language)}
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                {signup ? t("signupSubtitle", language) : t("loginSubtitle", language)}
              </p>
              <div className="mt-3">
                <p className="text-sm text-muted-foreground">
                  {signup
                    ? t("alreadyHaveAccount", language)
                    : t("newToFarmhack", language)}{" "}
                  <Link
                    className="font-semibold text-primary hover:underline"
                    href={(signup ? "/login" : "/signup") + (children ? "?from=chat#account" : "")}
                  >
                    {signup ? t("signInLink", language) : t("createAccountLink", language)}
                  </Link>
                </p>
              </div>
            </div>
            <form method="post"
              className="space-y-4"
              onSubmit={async (event) => {
                event.preventDefault();
                setNotice("");
                setBusy(true);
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
                    setNotice(
                      result.error.message ?? t("errorAuthGeneric", language)
                    );
                    return;
                  }
                  router.replace("/redirect");
                  router.refresh();
                } catch {
                  setNotice(t("errorConnection", language));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {signup && (
                <div className="space-y-2">
                  <Label htmlFor="name">{t("fullName", language)}</Label>
                  <Input
                    id="name"
                    name="name"
                    placeholder={t("namePlaceholder", language)}
                    autoComplete="name"
                    required
                  />
                </div>
              )}
              {signup && (
                <div className="space-y-2">
                  <Label htmlFor="language">
                    {t("preferredLanguage", language)}
                  </Label>
                  <select
                    id="language"
                    name="language"
                    value={preferredLanguage}
                    onChange={(event) =>
                      setPreferredLanguage(event.target.value as Language)
                    }
                    className="flex h-9 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {languages.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="email">{t("emailAddress", language)}</Label>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  placeholder={t("emailPlaceholder", language)}
                  autoComplete="email"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">{t("password", language)}</Label>
                <div className="relative">
                  <Input
                    id="password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    placeholder={t("passwordPlaceholder", language)}
                    autoComplete={signup ? "new-password" : "current-password"}
                    minLength={8}
                    required
                    className="pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                    aria-label={
                      showPassword
                        ? t("hidePassword", language)
                        : t("showPassword", language)
                    }
                  >
                    {showPassword ? (
                      <EyeOff className="size-4" />
                    ) : (
                      <Eye className="size-4" />
                    )}
                  </button>
                </div>
              </div>
              {signup && (
                <div className="flex items-start gap-3">
                  <input
                    id="consent"
                    name="consent"
                    type="checkbox"
                    required
                    className="mt-1 size-4 shrink-0 accent-primary"
                  />
                  <Label
                    htmlFor="consent"
                    className="block text-sm font-normal leading-5 text-muted-foreground"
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
              <Button type="submit" disabled={!hydrated || busy} className="mt-2 min-h-11 w-full">
                {busy
                  ? t("pleaseWait", language)
                  : signup
                    ? t("createAccountButton", language)
                    : t("signInButton", language)}
                <ArrowRight className="size-4" />
              </Button>
            </form>
            {!signup && (
              <Link className="mt-4 block text-center text-sm font-medium text-primary underline" href="/reset-password">
                {t("forgot", language)}
              </Link>
            )}
          </CardContent>
        </Card>
      </main>
    </CompactLayout>
  );
}
