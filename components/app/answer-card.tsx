import Image from "next/image";
import { AlertTriangle, Eye, Info, Leaf, ListChecks, Search } from "lucide-react";
import { BASIS_LABEL } from "@/lib/answer-basis";
import { t } from "@/lib/i18n";
import type { Language } from "@/lib/preferences";
import { cn } from "@/lib/utils";
import type { Message } from "./chat-types";

/** One compact, icon-led section of an assessment. */
function AssessmentRow({
  icon,
  title,
  tone = "default",
  children,
}: {
  icon: React.ReactNode;
  title: string;
  tone?: "default" | "warn";
  children: React.ReactNode;
}) {
  return (
    <div className={cn("flex gap-3", tone === "warn" && "rounded-xl bg-amber-500/10 p-3")}>
      <span
        className={cn(
          "flex size-7 shrink-0 items-center justify-center rounded-lg",
          tone === "warn"
            ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
            : "bg-primary/10 text-primary"
        )}
      >
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-base leading-7 font-semibold text-foreground">
          {title}
        </p>
        <div className="mt-1 space-y-1 text-sm leading-6 text-foreground/90 sm:text-[0.9375rem]">
          {children}
        </div>
      </div>
    </div>
  );
}

/** One answer: signs, causes, actions, checks, then when to get help. Urgent help comes first. */
export function AnswerCard({ id, assessment, language }: {
  id: string; assessment: NonNullable<Message["assessment"]>; language: Language;
}) {
  return (
    <>
      {assessment.imageIssues &&
        assessment.imageIssues.failed > 0 && (
          <div
            role="status"
            className="mb-2 rounded-md bg-destructive/10 px-2 py-1.5 text-xs text-destructive"
          >
            {t("imageNotExamined", language)}
          </div>
        )}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b pb-4">
        <span className="inline-flex items-center gap-2 font-heading text-lg font-semibold">
          <Image src="/brand/icon-192.png" alt="" width={28} height={28} className="rounded-lg" />
          Vunata
        </span>
        <span className={cn("rounded-lg px-2 py-1 text-xs font-semibold",
          assessment.uncertainty.level === "low" ? "bg-muted text-foreground" : "bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-100"
        )}>
          {t("uncertainty", language)} · {t(assessment.uncertainty.level, language)}
        </span>
      </div>
      {assessment.urgent && (
        <section aria-labelledby={`urgent-${id}`} className="mb-5 rounded-xl border-2 border-destructive bg-destructive/5 p-4">
          <h3 id={`urgent-${id}`} className="flex items-center gap-2 font-heading text-lg leading-snug font-semibold text-destructive">
            <AlertTriangle aria-hidden className="size-5 shrink-0" />{t("urgentHelp", language)}
          </h3>
          <p className="mt-1 text-base leading-7 font-medium wrap-anywhere">{assessment.whenToSeekHelp}</p>
        </section>
      )}
      <div className="space-y-5">
        {assessment.observedSigns.length > 0 && (
          <AssessmentRow
            icon={<Eye className="size-3.5" />}
            title={t("observedSigns", language)}
          >
            <ul className="space-y-1">
              {assessment.observedSigns.map(
                (sign) => (
                  <li key={sign} className="flex gap-2">
                    <Leaf className="mt-0.5 size-3 shrink-0 text-primary/70" />
                    <span>{sign}</span>
                  </li>
                )
              )}
            </ul>
          </AssessmentRow>
        )}
        {assessment.possibleCauses.length > 0 && (
          <AssessmentRow
            icon={<Info className="size-3.5" />}
            title={t("possibleCauses", language)}
          >
            <ul className="space-y-1">
              {assessment.possibleCauses.map(
                (cause) => (
                  <li key={cause}>{cause}</li>
                )
              )}
            </ul>
          </AssessmentRow>
        )}
        {assessment.immediateActions.length > 0 && (
          <AssessmentRow
            icon={<ListChecks className="size-3.5" />}
            title={t("suggestedActions", language)}
          >
            <ol className="space-y-1">
              {assessment.immediateActions.map(
                (action, index) => (
                  <li key={action} className="flex gap-2">
                    <span className="shrink-0 whitespace-nowrap font-semibold text-primary">
                      {index + 1}.
                    </span>
                    <span>{action}</span>
                  </li>
                )
              )}
            </ol>
          </AssessmentRow>
        )}
        {assessment.followUpQuestions.length > 0 && (
          <AssessmentRow
            icon={<Search className="size-3.5" />}
            title={t("thingsToCheck", language)}
          >
            <ul className="space-y-1">
              {assessment.followUpQuestions.map(
                (question) => (
                  <li key={question}>{question}</li>
                )
              )}
            </ul>
          </AssessmentRow>
        )}
      </div>
      {assessment.whenToSeekHelp && !assessment.urgent && (
        <div className="mt-3">
          <AssessmentRow
            icon={<AlertTriangle className="size-3.5" />}
            title={t("whenToSeekHelp", language)}
            tone="warn"
          >
            <p>{assessment.whenToSeekHelp}</p>
          </AssessmentRow>
        </div>
      )}
      {assessment.uncertainty.reason && (
        <div className="mt-2">
          <AssessmentRow
            icon={<Info className="size-3.5" />}
            title={t("uncertainty", language)}
            tone={assessment.uncertainty.level === "low" ? "default" : "warn"}
          >
            <p>{assessment.uncertainty.reason}</p>
          </AssessmentRow>
        </div>
      )}
      <div className="mt-5 space-y-2 border-t pt-4 text-sm leading-6 text-muted-foreground">
        {assessment.basis && (
          <p className="font-medium text-foreground">{t(BASIS_LABEL[assessment.basis], language)}</p>
        )}
        <p>{t("limitationsNotice", language)}</p>
      </div>
    </>
  );
}
