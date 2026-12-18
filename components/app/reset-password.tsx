"use client";

import { useHydrated } from "@/lib/use-hydrated";
import { useState } from "react";
import Link from "next/link";
import { authClient } from "@/lib/auth-client";
import { t } from "@/lib/i18n";
import { useDocumentLanguage, usePreferredLanguage } from "@/lib/preferences";
import { CompactLayout } from "@/components/marketing/compact-layout";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

export function ResetPassword({
  enabled,
  token,
  invalid,
}: {
  enabled: boolean;
  token?: string;
  invalid: boolean;
}) {
  const language = usePreferredLanguage();
  useDocumentLanguage(language);
  const hydrated = useHydrated();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(invalid ? "resetInvalid" : "");
  const complete = notice === "resetSent" || notice === "passwordChanged";
  return (
    <CompactLayout>
      <main id="main" className="mx-auto my-auto w-full max-w-md space-y-6 px-5 py-12">
        <h1 className="text-3xl font-semibold">{t("reset", language)}</h1>
        {!enabled && <p>{t("mailOff", language)}</p>}
        {enabled && !complete && (
          <form
            method="post"
            className="space-y-4"
            onSubmit={async (event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              setBusy(true);
              try {
                const result = token
                  ? await authClient.resetPassword({
                      token,
                      newPassword: String(data.get("password")),
                    })
                  : await authClient.requestPasswordReset({
                      email: String(data.get("email")),
                      redirectTo: new URL("/reset-password", window.location.origin)
                        .href,
                    });
                if (result.error) setNotice(token ? "resetInvalid" : "errorConnection");
                else {
                  if (token) window.history.replaceState(null, "", "/reset-password");
                  setNotice(token ? "passwordChanged" : "resetSent");
                }
              } catch {
                setNotice("errorConnection");
              } finally {
                setBusy(false);
              }
            }}
          >
            <Label htmlFor="account-input">
              {t(token ? "newPasswordPlaceholder" : "emailAddress", language)}
            </Label>
            <Input
              id="account-input"
              name={token ? "password" : "email"}
              type={token ? "password" : "email"}
              required
              minLength={token ? 8 : undefined}
              autoComplete={token ? "new-password" : "email"}
            />
            <Button disabled={!hydrated || busy} type="submit">
              {t(busy ? "pleaseWait" : token ? "reset" : "resetSend", language)}
            </Button>
          </form>
        )}
        {notice && <p role="status">{t(notice, language)}</p>}
        {token && notice === "resetInvalid" && (
          <Link href="/reset-password" className="block underline">
            {t("forgot", language)}
          </Link>
        )}
        <Link href="/login" className="block underline">
          {t("signIn", language)}
        </Link>
      </main>
    </CompactLayout>
  );
}
