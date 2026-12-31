"use client";

import { useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { field, submitButton } from "./account-panel";

export type AuthError = { status: number; code?: string } | null | undefined;

export function codeError(error: AuthError) {
  if (error?.code === "INVALID_TWO_FACTOR_COOKIE" || error?.code === "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE") {
    return "This sign-in has ended. Refresh the page and enter your password again.";
  }
  if (error?.code === "ACCOUNT_TEMPORARILY_LOCKED") return "Too many wrong codes. Wait 15 minutes, then try again.";
  if (error?.status === 429) return "Too many tries. Wait a minute, then try again.";
  return "That code didn’t work. Check it and try again.";
}

/** The second step of a team sign-in. English, like the rest of the staff screens. */
export function TwoStepCode({ onDone }: { onDone: () => void }) {
  const [recovery, setRecovery] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  return (
    <form method="post" lang="en" className="mt-5 space-y-5" onSubmit={async (event) => {
      event.preventDefault();
      if (busy) return;
      const code = String(new FormData(event.currentTarget).get("code")).trim();
      setBusy(true);
      setError("");
      const result = await (recovery ? authClient.twoFactor.verifyBackupCode({ code })
        : authClient.twoFactor.verifyTotp({ code: code.replace(/\s/g, "") })).catch(() => null);
      if (result && !result.error) {
        // A document navigation can suspend queued React updates.
        flushSync(() => setDone(true));
        return onDone();
      }
      setError(result ? codeError(result.error) : "Couldn’t connect. Please try again.");
      setBusy(false);
    }}>
      <div className="space-y-2">
        <Label className="font-semibold" htmlFor="code">{recovery ? "Recovery code" : "Six-digit code"}</Label>
        {/* A new field for each kind, so a half-typed code never carries over. */}
        <Input key={String(recovery)} id="code" name="code" required autoFocus maxLength={20} disabled={busy}
          inputMode={recovery ? "text" : "numeric"} autoComplete={recovery ? "off" : "one-time-code"}
          aria-describedby="code-help" className={`${field} tracking-[0.15em]`} />
        <p id="code-help" className="text-sm leading-5 text-muted-foreground">
          {recovery ? "Use one of the codes you saved. Each works once." : "Open your authenticator app and enter the code for Vunata."}
        </p>
      </div>
      {error && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      <Button type="submit" className={submitButton} disabled={busy} aria-busy={busy}>{done ? "Loading dashboard…" : busy ? "Checking…" : "Continue"}</Button>
      <button type="button" className="flex min-h-11 w-full items-center justify-center text-sm font-semibold text-primary hover:underline"
        disabled={busy} onClick={() => { setRecovery(!recovery); setError(""); }}>
        {recovery ? "Use your authenticator app" : "Use a recovery code"}
      </button>
      <p className="text-sm leading-5 text-muted-foreground">Lost both? Ask an administrator to reset your sign-in.</p>
    </form>
  );
}
