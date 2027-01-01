"use client";

import { useEffect, useState, type RefObject } from "react";
import { CropIcon } from "@/components/app/crop-icon";
import { Button } from "@/components/ui/button";
import { cropLabelKey, UNSPECIFIED_CROP } from "@/lib/crops";
import { t } from "@/lib/i18n";
import { INTAKE, nextQuestion, type IntakeKind } from "@/lib/intake";
import type { Language } from "@/lib/preferences";

/** One optional question before the first message. The answer is an i18n key. */
export type Intake = { kind: IntakeKind; answer: string | null };

export function useIntake(asking: boolean, draft: string) {
  const [intake, setIntake] = useState<Intake | null>(null);
  // Ask once the farmer pauses. An answered question stays while they edit.
  useEffect(() => {
    if (!asking || intake?.answer) return;
    const timer = window.setTimeout(() => {
      const kind = draft.trim().length < 8 ? null : nextQuestion(draft);
      setIntake(kind && { kind, answer: null });
    }, 700);
    return () => window.clearTimeout(timer);
  }, [asking, draft, intake?.answer]);

  return {
    intake,
    answerIntake: (answer: string | null) => setIntake((now) => now && { ...now, answer }),
    clearIntake: () => setIntake(null),
  };
}

export function IntakeQuestion({ intake, onAnswer, disabled, language }: {
  intake: Intake | null; onAnswer: (answer: string | null) => void; disabled: boolean; language: Language;
}) {
  return (
    <div aria-live="polite">
      {intake && (
        <div role="group" aria-labelledby="intake-question" className="mb-2 rounded-xl bg-muted p-3">
          <p id="intake-question" className="text-sm leading-5 font-semibold">
            {t(INTAKE[intake.kind].question, language)} <span className="font-normal text-muted-foreground">{t("optional", language)}</span>
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {[...INTAKE[intake.kind].answers, INTAKE[intake.kind].unsure].map((key) => (
              <button key={key} type="button" disabled={disabled} aria-pressed={intake.answer === key}
                onClick={() => onAnswer(intake.answer === key ? null : key)}
                className="min-h-11 rounded-xl border bg-card px-3 py-2 text-left text-sm leading-5 font-medium hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60 aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground">
                {t(key === INTAKE[intake.kind].unsure ? "notSure" : key, language)}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** "Which plant is it?", when the words name a crop that was not chosen. Sending waits for this. */
export function CropQuestion({ boxRef, crops, onChoose, language }: {
  boxRef: RefObject<HTMLDivElement | null>; crops: string[]; onChoose: (crop: string) => void; language: Language;
}) {
  return (
    <div
      ref={boxRef}
      tabIndex={-1}
      role="group"
      aria-labelledby="crop-question"
      className="col-span-full mb-2 rounded-xl bg-muted p-3 outline-none"
    >
      <p id="crop-question" className="mb-2 text-sm font-semibold">{t("plantQuestion", language)}</p>
      <div className="flex flex-wrap gap-2">
        {crops.map((crop) => (
          <Button key={crop} variant="outline" className="min-h-11 rounded-xl bg-card"
            onClick={() => onChoose(crop)}>
            <CropIcon crop={crop} className="size-5" />
            {crop === UNSPECIFIED_CROP ? t("plantOther", language)
              : cropLabelKey(crop) ? t(cropLabelKey(crop)!, language) : crop}
          </Button>
        ))}
      </div>
    </div>
  );
}
