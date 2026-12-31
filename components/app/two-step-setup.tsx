"use client";

import { useState } from "react";
import Link from "next/link";
import { encode } from "uqr";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { useHydrated } from "@/lib/use-hydrated";
import { AccountPanel, PasswordField, field, submitButton } from "./account-panel";
import { codeError } from "./two-step-code";

const alertStyle = "rounded-lg bg-destructive/10 p-3 text-sm text-destructive";
const offline = "Couldn’t connect. Please try again.";

function QrCode({ text }: { text: string }) {
  const { data, size } = encode(text, { border: 2 });
  return (
    <svg role="img" aria-label="QR code for your authenticator app" viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges"
      className="mx-auto size-52 max-w-full rounded-xl bg-white">
      <path fill="#000" d={data.flatMap((row, y) => row.map((on, x) => on ? `M${x} ${y}h1v1h-1z` : "")).join("")} />
    </svg>
  );
}

function RecoveryCodes({ codes }: { codes: string[] }) {
  const [saved, setSaved] = useState(false);
  const [notice, setNotice] = useState("");
  return (
    <div className="mt-5 space-y-5">
      <p className="text-sm leading-6">Save these recovery codes somewhere safe, away from your phone. Each one signs you in once if you lose your phone. They will not be shown again.</p>
      <ul aria-label="Recovery codes" className="grid gap-x-4 gap-y-1 rounded-xl bg-muted p-4 font-mono text-sm min-[360px]:grid-cols-2">
        {codes.map((code) => <li key={code}>{code}</li>)}
      </ul>
      <Button type="button" variant="outline" className="min-h-11 w-full rounded-xl font-semibold" onClick={async () => {
        try {
          await navigator.clipboard.writeText(codes.join("\n"));
          setNotice("Copied.");
        } catch { setNotice("Select and copy the codes above."); }
      }}>Copy codes</Button>
      {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold">
        <input type="checkbox" className="size-5 accent-primary" checked={saved} onChange={(event) => setSaved(event.target.checked)} />
        I have saved these codes
      </label>
      {/* A full load, so every page sees the new session. */}
      <Button type="button" className={submitButton} disabled={!saved} onClick={() => window.location.replace("/admin/dashboard")}>Go to the dashboard</Button>
    </div>
  );
}

/** Set up the second step, or replace the recovery codes once it is on. */
export function TwoStepSetup({ on }: { on: boolean }) {
  const hydrated = useHydrated();
  const [setup, setSetup] = useState<{ uri: string; codes: string[] } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(work: () => Promise<string | void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setError(await work().catch(() => offline) ?? "");
    setBusy(false);
  }
  const wrongPassword = (status: number) => status === 429 ? "Too many tries. Wait a minute, then try again." : "That password didn’t work. Try again.";

  if (codes) {
    return <AccountPanel language="English" title="Save your recovery codes"><RecoveryCodes codes={codes} /></AccountPanel>;
  }
  if (setup) {
    const secret = new URL(setup.uri).searchParams.get("secret") ?? "";
    return (
      <AccountPanel language="English" title="Connect your phone" description="Scan this with an authenticator app, such as Google Authenticator or Microsoft Authenticator.">
        <form method="post" className="space-y-5" onSubmit={(event) => {
          event.preventDefault();
          const code = String(new FormData(event.currentTarget).get("code")).replace(/\s/g, "");
          run(async () => {
            const result = await authClient.twoFactor.verifyTotp({ code });
            if (result.error) return codeError(result.error);
            setCodes(setup.codes);
          });
        }}>
          <QrCode text={setup.uri} />
          <div className="text-sm leading-6">
            <a href={setup.uri} className="flex min-h-11 items-center justify-center font-semibold text-primary hover:underline">On this phone? Open your app</a>
            <p className="text-muted-foreground">Or type this key into the app:</p>
            <code aria-label="Setup key" className="mt-1 block rounded-xl bg-muted p-3 wrap-anywhere">{secret}</code>
          </div>
          <div className="space-y-2">
            <Label className="font-semibold" htmlFor="code">Six-digit code from the app</Label>
            <Input id="code" name="code" required maxLength={10} inputMode="numeric" autoComplete="one-time-code" disabled={busy} className={`${field} tracking-[0.15em]`} />
          </div>
          {error && <p role="alert" className={alertStyle}>{error}</p>}
          <Button type="submit" className={submitButton} disabled={busy}>{busy ? "Checking…" : "Turn on"}</Button>
        </form>
      </AccountPanel>
    );
  }
  return (
    <AccountPanel language="English" title={on ? "Two-step sign-in is on" : "Set up two-step sign-in"}
      description={on ? "You enter a code from your authenticator app each time you sign in. Get new recovery codes if you have used or lost the old ones."
        : "Everyone who works on Vunata signs in with a password and a code from their phone. You need this before you can open the dashboard."}>
      <form method="post" className="space-y-5" onSubmit={(event) => {
        event.preventDefault();
        const password = String(new FormData(event.currentTarget).get("password"));
        run(async () => {
          if (on) {
            const result = await authClient.twoFactor.generateBackupCodes({ password });
            if (result.error) return wrongPassword(result.error.status);
            return setCodes(result.data.backupCodes);
          }
          const result = await authClient.twoFactor.enable({ password });
          if (result.error) return wrongPassword(result.error.status);
          if (!("totpURI" in result.data)) return offline;
          setSetup({ uri: result.data.totpURI, codes: result.data.backupCodes });
        });
      }}>
        <div className="space-y-2">
          <Label className="font-semibold" htmlFor="password">Your password</Label>
          <PasswordField language="English" newPassword={false} disabled={busy} />
        </div>
        {error && <p role="alert" className={alertStyle}>{error}</p>}
        <Button type="submit" className={submitButton} disabled={!hydrated || busy}>
          {busy ? "Please wait…" : on ? "Get new recovery codes" : "Continue"}
        </Button>
        {on ? <>
          <p className="text-sm leading-5 text-muted-foreground">New codes replace the old ones. To move to a new phone, ask an administrator to reset your sign-in.</p>
          <Link href="/profile" className="flex min-h-11 items-center justify-center text-sm font-semibold text-primary hover:underline">Back to your profile</Link>
        </> : <button type="button" className="flex min-h-11 w-full items-center justify-center text-sm font-semibold text-primary hover:underline"
          onClick={() => run(async () => {
            const result = await authClient.signOut();
            if (result.error) return offline;
            window.location.replace("/login");
          })}>Sign out</button>}
      </form>
    </AccountPanel>
  );
}
