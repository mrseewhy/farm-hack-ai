"use client";

import { useState } from "react";
import { ConsentChoices, PolicyCheckbox } from "./consent-choices";
import { Button } from "@/components/ui/button";
import { CONSENT_POLICY_VERSION, type Choice } from "@/lib/consent";
import { acceptPolicy, saveChoice, withdrawPolicy } from "@/lib/data/actions/consent";
import { t } from "@/lib/i18n";
import type { Language } from "@/lib/preferences";
import { useHydrated } from "@/lib/use-hydrated";

const failure = () => ({ ok: false });
const button = "h-auto min-h-11 whitespace-normal rounded-[10px] px-5 py-2.5 font-semibold";

/** A farmer's optional choices, and their acceptance of the privacy policy. */
export function ProfileChoices({ language, initial, policyAccepted }: {
  language: Language; initial: Choice[]; policyAccepted: boolean;
}) {
  const hydrated = useHydrated();
  const [chosen, setChosen] = useState(initial);
  const [accepted, setAccepted] = useState(policyAccepted);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  async function run(work: Promise<{ ok: boolean }>, message: string, apply: () => void) {
    setBusy(true);
    setResult(null);
    const { ok } = await work.catch(failure);
    setBusy(false);
    if (ok) apply();
    setResult({ ok, message: ok ? message : "policyError" });
  }

  return (
    <>
      <p className="mt-2 text-sm leading-5 text-pretty text-muted-foreground">{t("choicesHint", language)}</p>
      <div className="mt-3">
        <ConsentChoices language={language} chosen={chosen} disabled={!hydrated || busy}
          onChange={(choice, on) => run(saveChoice({ choice, on }), "choicesSaved",
            () => setChosen((now) => on ? [...now, choice] : now.filter((item) => item !== choice)))} />
      </div>
      <div className="mt-4 rounded-xl border p-4">
        {accepted ? (
          <>
            <p className="text-sm font-semibold">{t("policyAccepted", language)}</p>
            <p className="mt-1 text-sm leading-5 text-pretty text-muted-foreground">{t("policyWithdrawInfo", language)}</p>
            <Button type="button" variant="outline" className={`${button} mt-3`} disabled={!hydrated || busy}
              onClick={() => run(withdrawPolicy(), "policyWithdrawn", () => setAccepted(false))}>
              {t("policyWithdraw", language)}
            </Button>
          </>
        ) : (
          <form method="post" className="space-y-3" onSubmit={(event) => {
            event.preventDefault();
            run(acceptPolicy(CONSENT_POLICY_VERSION, "profile"), "policyAccepted", () => setAccepted(true));
          }}>
            <p className="text-sm font-semibold">{t("policyNeeded", language)}</p>
            <PolicyCheckbox language={language} disabled={busy} />
            <Button type="submit" className={button} disabled={!hydrated || busy}>{t("policyAccept", language)}</Button>
          </form>
        )}
      </div>
      <p role={result && !result.ok ? "alert" : "status"}
        className={`text-sm ${result ? "mt-3" : ""} ${result && !result.ok ? "text-destructive" : "text-primary"}`}>
        {result && t(result.message, language)}
      </p>
    </>
  );
}
