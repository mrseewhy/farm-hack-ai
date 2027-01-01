import type { RefObject } from "react";
import Image from "next/image";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { lagosTime } from "@/lib/clock";
import { t } from "@/lib/i18n";
import type { Language } from "@/lib/preferences";
import { safetyText } from "@/lib/safety";
import { cn } from "@/lib/utils";
import { AnswerCard } from "./answer-card";
import { AnswerFeedback } from "./answer-feedback";
import type { Message } from "./chat-types";
import { CropCheckForm } from "./crop-check";
import { ReportAnswer } from "./report-answer";
import { WithdrawalReceipt } from "./withdrawal-receipt";

/** The messages in one chat, with what can be done about each. */
export function ChatTranscript({ messages, latest, language, guest, paused, disabled, onPhoto, onRetry, onFeedback }: {
  messages: Message[];
  /** The last message, so the screen can scroll to it. */
  latest: RefObject<HTMLElement | null>;
  language: Language; guest: boolean; paused: boolean; disabled: boolean;
  /** Send a question without its missing photo, or take it back. */
  onPhoto: (message: Message, keep: boolean) => void;
  onRetry: (message: Message) => void;
  onFeedback: (messageId: string) => void;
}) {
  return (
    <div className="space-y-6" aria-live="polite">
      {messages.map((message, index) => (
        <article
          key={message.id}
          ref={index === messages.length - 1 ? latest : undefined}
          className={cn(
            "flex scroll-mt-4",
            message.role === "user" ? "justify-end" : "justify-start"
          )}
        >
          <div
            className={cn(
              "max-w-[85%] wrap-anywhere rounded-2xl px-4 py-3 text-sm leading-6",
              message.role === "user"
                ? "rounded-tr-sm bg-primary text-primary-foreground"
                : "w-full max-w-full rounded-3xl border border-black/5 bg-card p-5 text-card-foreground shadow-sm sm:p-7 dark:border-white/10"
            )}
          >
            {message.images.length > 0 && (
              <div className="mb-3 flex gap-2">
                {message.images.map((img) => (
                  <Image
                    key={img.id}
                    src={`/api/photos/${img.id}`}
                    unoptimized
                    alt={t("cropPhoto", language)}
                    width={128}
                    height={96}
                    className="h-24 w-32 rounded-lg object-cover"
                  />
                ))}
              </div>
            )}
            {/* Assistant messages with structured assessments render the
                cards below; the stored markdown summary would duplicate
                the same advice verbatim. */}
            {message.withdrawn ? (
              <>
                <p role="alert" className="font-medium text-destructive">
                  {safetyText(language).withheld}
                </p>
                {message.correction && (
                  <section className="mt-4 rounded-2xl border border-primary/25 bg-primary/5 p-4">
                    <h3 className="font-heading font-semibold">{t("correctionTitle", language)}</h3>
                    <p className="mt-1 whitespace-pre-wrap">{message.correction}</p>
                  </section>
                )}
                {message.noticeId != null && (
                  <WithdrawalReceipt key={message.noticeId} messageId={message.id} reviewId={message.noticeId}
                    read={message.noticeRead === true} language={language} />
                )}
              </>
            ) : !message.assessment && message.content}
            {message.role === "user" && message.jobStatus && message.jobStatus !== "succeeded" && (
              <div role="status" className="mt-2 border-t border-current/25 pt-2">
                <p>{t(message.jobStatus === "queued" ? (message.retry?.nextTryAt ? "queuedUntil" : "queuedWaiting") :
                  message.jobStatus === "cooldown" ? "retryLater" :
                  message.jobStatus === "running" ? "analyzing" :
                  message.jobStatus === "uploading" ? "uploading" :
                  message.jobStatus === "photo" ? "photoMissing" :
                  message.jobStatus === "policy" ? "policyNeeded" :
                  message.jobStatus === "limited" ? "limitReached" : guest ? "guestFailed" :
                  message.retry?.canTryNow === false && !paused ? "noMoreTries" : "errorAssessmentFailed", language)
                  .replace("{time}", message.retry?.nextTryAt ? lagosTime(message.retry.nextTryAt, t("tomorrow", language)) : "")}</p>
                {message.jobStatus === "photo" && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {[...(message.content.trim() ? [true] : []), false].map((keep) => (
                      <Button key={String(keep)} size="sm" variant="secondary" className="min-h-11" disabled={disabled}
                        onClick={() => onPhoto(message, keep)}>{t(keep ? "sendWithoutPhoto" : "startAgain", language)}</Button>
                    ))}
                  </div>
                )}
                {!["photo", "uploading"].includes(message.jobStatus) && (guest ? message.jobStatus === "queued" && message.retry?.canTryNow : message.jobStatus !== "running" && message.retry?.canTryNow !== false) && (
                  <Button size="sm" variant="secondary" className="mt-2"
                    onClick={() => onRetry(message)}
                    disabled={disabled}>
                    <RefreshCw className="size-3.5" />{t("retry", language)}
                  </Button>
                )}
              </div>
            )}
            {message.role === "assistant" && message.assessment && (
              <div>
                <AnswerCard id={message.id} assessment={message.assessment} language={language} />
                {!guest && (
                  <AnswerFeedback messageId={message.id} submitted={message.feedbackSubmitted === true}
                    onSubmitted={() => onFeedback(message.id)} language={language} />
                )}
              </div>
            )}
            {!guest && message.assessment && message.cropCheck && (
              <CropCheckForm messageId={message.id} done={message.cropCheck === "done"} language={language} />
            )}
            {message.role === "assistant" && !message.assessment && !message.withdrawn && (
              <p className="mt-2 text-xs text-muted-foreground">
                {t("cropAssessment", language)} · {message.language}
              </p>
            )}
            {message.role === "assistant" && message.reported != null && (
              <ReportAnswer messageId={message.id} reported={message.reported} withdrawn={message.withdrawn === true}
                permission={message.permission ?? null} language={language} />
            )}
          </div>
        </article>
      ))}
    </div>
  );
}
