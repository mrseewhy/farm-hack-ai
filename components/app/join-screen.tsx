"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { AccountPanel, PasswordField, field, submitButton } from "./account-panel";
import { ConsentChoices, PolicyCheckbox } from "./consent-choices";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { CHOICES, CONSENT_POLICY_VERSION } from "@/lib/consent";
import { joinVunata } from "@/lib/data/actions/consent";
import { t } from "@/lib/i18n";
import { languages, setPreferredLanguage, useDocumentLanguage, usePreferredLanguage, type Language } from "@/lib/preferences";
import { useHydrated } from "@/lib/use-hydrated";

const notice = "my-5 rounded-xl bg-muted p-4 text-sm leading-6";

/** An invited person proves who they are, chooses a password and decides what they agree to. */
export function JoinScreen({ token, farmer, recovery, signedIn }: { token: string | null; farmer: boolean; recovery: boolean; signedIn: boolean }) {
  const language = usePreferredLanguage();
  useDocumentLanguage(language);
  const hydrated = useHydrated();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(token ? null : "joinInvalid");
  const over = error === "joinInvalid" || error === "joinRegistered";

  if (over) {
    return (
      <AccountPanel language={language} title={t("joinTitle", language)}>
        <p role="alert" className={notice}>{t(error, language)}</p>
        <Link href="/login" className="flex min-h-11 items-center justify-center font-semibold text-primary hover:underline">
          {t("signInLink", language)}
        </Link>
      </AccountPanel>
    );
  }
  if (signedIn) {
    return (
      <AccountPanel language={language} title={t("joinTitle", language)}>
        <p className={notice}>{t("joinSignedIn", language)}</p>
        {error && <p role="alert" className="mb-4 text-sm text-destructive">{t(error, language)}</p>}
        <Button className={submitButton} disabled={!hydrated || busy} onClick={async () => {
          setBusy(true);
          setError(null);
          const result = await authClient.signOut().catch(() => null);
          setBusy(false);
          if (!result || result.error) setError("errorConnection");
          else router.refresh();
        }}>
          {t("signOut", language)}
        </Button>
      </AccountPanel>
    );
  }
  return (
    <AccountPanel language={language} title={recovery ? "Reset your sign-in" : t("joinTitle", language)}
      description={recovery ? "Enter the code you were given and choose a new password. Then you will connect your phone again." : t("joinHint", language)}>
      <form method="post" className="space-y-4" onSubmit={async (event) => {
        event.preventDefault();
        if (busy || !token) return;
        const data = new FormData(event.currentTarget);
        const password = String(data.get("password") ?? "");
        setBusy(true);
        setError(null);
        const result = await joinVunata({
          token, password, language,
          code: String(data.get("code") ?? ""),
          policyVersion: CONSENT_POLICY_VERSION,
          choices: CHOICES.filter((choice) => data.getAll("choices").includes(choice)),
        }).catch(() => ({ error: "errorConnection" }));
        if ("error" in result) {
          setError(result.error);
          setBusy(false);
          return;
        }
        // The account exists now, so a failed sign-in goes to the normal page.
        const signIn = await authClient.signIn.email({ email: result.email, password }).catch(() => null);
        window.location.replace(!signIn || signIn.error ? "/login" : farmer ? "/chat" : "/admin/dashboard");
      }}>
        <div className="space-y-2">
          <Label className="font-semibold" htmlFor="language">{t("preferredLanguage", language)}</Label>
          <select id="language" value={language} disabled={busy} className={field}
            onChange={(event) => setPreferredLanguage(event.target.value as Language)}>
            {languages.map((name) => <option key={name}>{name}</option>)}
          </select>
        </div>
        <div className="space-y-2">
          <Label className="font-semibold" htmlFor="code">{t("joinCode", language)}</Label>
          <Input id="code" name="code" inputMode="numeric" autoComplete="off" required maxLength={12} disabled={busy}
            className={`${field} tracking-[0.2em]`} />
        </div>
        <div className="space-y-2">
          <Label className="font-semibold" htmlFor="password">{t("joinPassword", language)}</Label>
          <PasswordField language={language} newPassword disabled={busy} />
        </div>
        {farmer && (
          <fieldset className="rounded-xl border px-4 py-3">
            <legend className="px-1 text-sm font-semibold">{t("choicesTitle", language)}</legend>
            <p className="text-sm leading-5 text-pretty text-muted-foreground">{t("choicesHint", language)}</p>
            <ConsentChoices language={language} disabled={busy} />
          </fieldset>
        )}
        {!recovery && <PolicyCheckbox language={language} disabled={busy} />}
        {error && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{t(error, language)}</p>}
        <Button type="submit" disabled={!hydrated || busy} className={submitButton}>
          {busy ? t("pleaseWait", language) : recovery ? "Reset sign-in" : t("joinButton", language)}
          {!busy && <ArrowRight aria-hidden className="size-4" />}
        </Button>
      </form>
    </AccountPanel>
  );
}
