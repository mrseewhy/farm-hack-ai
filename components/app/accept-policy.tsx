"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { PolicyCheckbox } from "@/components/app/consent-choices";
import { CONSENT_POLICY_VERSION } from "@/lib/consent";
import { acceptPolicy } from "@/lib/data/actions/consent";
import { t } from "@/lib/i18n";
import type { Language } from "@/lib/preferences";
import { useHydrated } from "@/lib/use-hydrated";

/** Takes the place of the message box until the farmer accepts the current policy. */
export function AcceptPolicy({ language, onAccepted }: { language: Language; onAccepted: () => void }) {
  const hydrated = useHydrated();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <form method="post" className="space-y-4 rounded-3xl border border-primary/20 bg-card p-5 text-left"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setFailed(false);
        const { ok } = await acceptPolicy(CONSENT_POLICY_VERSION, "chat").catch(() => ({ ok: false }));
        setBusy(false);
        setFailed(!ok);
        if (ok) onAccepted();
      }}>
      <p className="font-semibold">{t("policyNeeded", language)}</p>
      <PolicyCheckbox language={language} disabled={busy} />
      {failed && <p role="alert" className="text-sm text-destructive">{t("policyError", language)}</p>}
      <Button type="submit" disabled={!hydrated || busy} className="h-auto min-h-11 whitespace-normal rounded-xl px-5 font-semibold">
        {t(busy ? "pleaseWait" : "policyAccept", language)}
      </Button>
    </form>
  );
}
