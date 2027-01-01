"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { recordCropCheck } from "@/lib/data/actions";
import { CHECK, type CheckPart, type CropCheck } from "@/lib/follow-up";
import { t } from "@/lib/i18n";
import type { Language } from "@/lib/preferences";
import { useHydrated } from "@/lib/use-hydrated";

const parts: Record<CheckPart, string> = { action: "checkAction", change: "checkChange", visit: "checkVisit" };

/** Ask what the farmer did and how the crop is, some days after an answer. */
export function CropCheckForm({ messageId, done, language }: { messageId: string; done: boolean; language: Language }) {
  const hydrated = useHydrated();
  const [saved, setSaved] = useState<"now" | "worse" | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const id = `check-${messageId}`;
  const thanks = useRef<HTMLParagraphElement>(null);
  const section = useRef<HTMLElement>(null);

  // The form disappears once sent, so move keyboard focus to the result.
  useEffect(() => { if (saved) thanks.current?.focus(); }, [saved]);
  // Opened from a reminder in another chat.
  useEffect(() => {
    if (window.location.hash !== `#${id}`) return;
    section.current?.scrollIntoView({ block: "center" });
    section.current?.focus();
  }, [id]);

  if (done || saved) return (
    <p ref={thanks} role="status" tabIndex={-1} className={`mt-3 text-sm outline-none ${saved === "worse" ? "font-semibold text-destructive" : "text-muted-foreground"}`}>
      {t(saved === "worse" ? "checkWorse" : "checkDone", language)}
    </p>
  );
  return (
    <section ref={section} id={id} tabIndex={-1} aria-labelledby={`${id}-title`} className="mt-4 rounded-xl border border-primary/30 bg-card p-4 outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
      <h3 id={`${id}-title`} className="text-lg font-semibold">{t("checkTitle", language)}</h3>
      <p className="mt-1 text-sm text-muted-foreground">{t("checkInfo", language)}</p>
      <form method="post" noValidate className="mt-3 space-y-4" onSubmit={async (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const choices = Object.fromEntries(Object.keys(parts).map((part) => [part, data.get(part)])) as CropCheck;
        if (Object.values(choices).some((value) => !value)) return setProblem("checkMissing");
        setBusy(true);
        setProblem("");
        const ok = await recordCropCheck(messageId, { ...choices, note: String(data.get("note") ?? "") }).then(() => true, () => false);
        setBusy(false);
        if (ok) setSaved(choices.change === "worse" ? "worse" : "now");
        else setProblem("errorFeedbackFailed");
      }}>
        {(Object.keys(parts) as CheckPart[]).map((part) => (
          <fieldset key={part} disabled={!hydrated || busy}>
            <legend className="font-semibold">{t(parts[part], language)}</legend>
            {CHECK[part].map((value) => (
              <label key={value} className="flex min-h-11 cursor-pointer items-center gap-3">
                <input type="radio" name={part} value={value} className="size-5 accent-primary" />
                {t(value === "unknown" ? "checkUnknown" : `${parts[part]}_${value}`, language)}
              </label>
            ))}
          </fieldset>
        ))}
        <div>
          <Label htmlFor={`${id}-note`}>{t("observationLabel", language)}</Label>
          <Textarea id={`${id}-note`} name="note" maxLength={1000} disabled={!hydrated || busy} className="mt-2 h-20" />
        </div>
        {problem && <p role="alert" className="text-sm text-destructive">{t(problem, language)}</p>}
        <Button type="submit" disabled={!hydrated || busy} className="min-h-11 w-full">{t(busy ? "submitting" : "submitFeedback", language)}</Button>
      </form>
    </section>
  );
}
