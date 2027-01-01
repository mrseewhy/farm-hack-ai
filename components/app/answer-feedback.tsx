"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { recordFollowUp } from "@/lib/data/actions";
import { safeErrorMessage } from "@/lib/errors";
import type { HelpfulAnswer } from "@/lib/follow-up";
import { t } from "@/lib/i18n";
import type { Language } from "@/lib/preferences";
import { useHydrated } from "@/lib/use-hydrated";

const choices: [HelpfulAnswer, string][] = [["yes", "outcomeHelped"], ["no", "outcomeNotHelped"], ["unsure", "outcomeUnsure"]];

/** Was this answer useful? Asked straight away. How the crop did is asked later, in crop-check.tsx. */
export function AnswerFeedback({ messageId, submitted, onSubmitted, language }: {
  messageId: string; submitted: boolean; onSubmitted: () => void; language: Language;
}) {
  const hydrated = useHydrated();
  const [open, setOpen] = useState(false);
  const [helpful, setHelpful] = useState<HelpfulAnswer | null>(null);
  const [observation, setObservation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = `follow-up-observation-${messageId}`;

  if (submitted) return <p className="mt-2 text-xs text-muted-foreground">{t("thankYouFeedback", language)}</p>;
  if (!open) return (
    <Button size="sm" variant="ghost" disabled={!hydrated} onClick={() => setOpen(true)}
      className="mt-3 h-auto min-h-10 whitespace-normal rounded-xl bg-muted px-3 font-semibold text-primary">
      {t("feedbackTitle", language)}
    </Button>
  );

  async function submit() {
    if (!helpful) return;
    setBusy(true);
    setError(null);
    try {
      await recordFollowUp({ messageId, farmerObservation: observation.trim(), helpful });
      onSubmitted();
    } catch (reason) {
      setError(safeErrorMessage(reason, t("errorFeedbackFailed", language)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 border-t border-border/50 pt-3">
      <p className="mb-2 text-xs font-semibold text-primary">{t("feedbackQuestion", language)}</p>
      <div className="mb-3 flex flex-wrap gap-2">
        {choices.map(([value, label]) => (
          <Button key={value} size="sm" variant={helpful === value ? "default" : "outline"} aria-pressed={helpful === value} onClick={() => setHelpful(value)}>
            {t(label, language)}
          </Button>
        ))}
      </div>
      <Label htmlFor={id}>{t("observationLabel", language)}</Label>
      <Textarea id={id} value={observation} onChange={(event) => setObservation(event.target.value)}
        placeholder={t("observationPlaceholder", language)} className="mt-2 h-24" disabled={busy} />
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
      <Button onClick={submit} disabled={busy || !helpful} className="mt-2 w-full">{t(busy ? "submitting" : "submitFeedback", language)}</Button>
    </div>
  );
}
