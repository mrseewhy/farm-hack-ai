"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, CheckCircle2, MailCheck } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { t } from "@/lib/i18n";
import { useDocumentLanguage, usePreferredLanguage } from "@/lib/preferences";
import { useHydrated } from "@/lib/use-hydrated";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { AccountPanel, PasswordField, field, submitButton } from "./account-panel";

export function ResetPassword({ enabled, token, invalid = false, fromChat = false }: {
  enabled: boolean;
  token?: string;
  fromChat?: boolean;
  invalid?: boolean;
}) {
  const context = fromChat ? "?from=chat" : "";
  const language = usePreferredLanguage();
  useDocumentLanguage(language);
  const hydrated = useHydrated();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(invalid ? "resetInvalid" : "");
  const [invalidToken, setInvalidToken] = useState(invalid);
  const complete = notice === "resetSent" || notice === "passwordChanged";
  const choosingPassword = Boolean(token) && !invalidToken;
  const hint = !enabled ? "mailOff" : choosingPassword ? "resetHint" : "forgotHint";
  const title = complete
    ? notice === "resetSent" ? "checkEmail" : "passwordChanged"
    : choosingPassword ? "reset" : "forgot";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !enabled) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    try {
      if (token && choosingPassword) {
        const result = await authClient.resetPassword({
          token,
          newPassword: String(data.get("password")),
        });
        window.history.replaceState(null, "", `/reset-password${context}`);
        if (result.error) setInvalidToken(true);
        setNotice(result.error ? "resetInvalid" : "passwordChanged");
      } else {
        const result = await authClient.requestPasswordReset({
          email: String(data.get("email")),
          redirectTo: new URL(`/reset-password${context}`, window.location.origin).href,
        });
        setNotice(result.error ? "errorConnection" : "resetSent");
      }
    } catch {
      setNotice("errorConnection");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AccountPanel
      language={language}
      title={t(title, language)}
      description={complete ? undefined : t(hint, language)}
    >
      {!enabled ? (
        <Link className={`${submitButton} mt-6 flex items-center justify-center rounded-xl bg-primary text-primary-foreground`} href="/contact?topic=support">
          {t("contactSupport", language)} <ArrowRight aria-hidden className="size-4" />
        </Link>
      ) : complete ? (
        <div className="mt-5 flex items-start gap-3 rounded-xl bg-muted p-4 text-sm leading-6" role="status">
          {notice === "resetSent"
            ? <MailCheck className="size-6 shrink-0 text-primary" />
            : <CheckCircle2 className="size-6 shrink-0 text-primary" />}
          {t(notice === "resetSent" ? "resetSent" : "signInNewPassword", language)}
        </div>
      ) : (
        <form method="post" className="space-y-5" onSubmit={submit}>
          <div className="space-y-2">
            {choosingPassword ? (
              <>
                <Label className="font-semibold" htmlFor="password">{t("newPasswordPlaceholder", language)}</Label>
                <PasswordField language={language} newPassword disabled={!enabled} />
              </>
            ) : (
              <>
                <Label className="font-semibold" htmlFor="email">{t("emailAddress", language)}</Label>
                <Input id="email" className={field} name="email" type="email" placeholder={t("emailPlaceholder", language)}
                  autoComplete="email" disabled={!enabled} required />
              </>
            )}
          </div>
          {notice && <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">{t(notice, language)}</p>}
          <Button disabled={!enabled || !hydrated || busy} type="submit" className={submitButton}>
            {t(busy ? "pleaseWait" : choosingPassword ? "reset" : "resetSend", language)}
            <ArrowRight className="size-4" />
          </Button>
        </form>
      )}
      <Link href={`/login${context}`} className="mx-auto mt-5 flex min-h-11 w-fit items-center justify-center gap-2 text-sm font-semibold text-primary hover:underline">
        <ArrowLeft className="size-4" />{t("backToLogin", language)}
      </Link>
    </AccountPanel>
  );
}
