import Link from "next/link";
import { Button } from "@/components/ui/button";
import { lagosTime } from "@/lib/clock";
import { t } from "@/lib/i18n";
import type { Language } from "@/lib/preferences";
import { chatReference } from "@/lib/public-id";

/** Under a guest's answer: keep the chat by signing in, or close or delete it on a shared phone. */
export function GuestContinue({ chat, closesAt, language, disabled, onLeave, onSignIn }: {
  chat: string; closesAt?: Date; language: Language; disabled: boolean;
  /** Close the chat in this browser, or delete it for good. */
  onLeave: (forGood: boolean) => void;
  /** Keeps an unsent reply for after signing in. */
  onSignIn: () => void;
}) {
  return (
    <>
      <section aria-labelledby="continue-chat" className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-[#e9f3e4] p-4 sm:p-5 dark:bg-[#123526]">
        <div className="min-w-0 flex-1 basis-56">
          <h2 id="continue-chat" className="text-lg leading-snug font-semibold tracking-tight text-balance">
            {t("guestInvitation", language)}
          </h2>
          {closesAt && <p className="mt-1 text-sm leading-6">
            {t("guestOpenUntil", language).replace("{time}", lagosTime(closesAt, t("tomorrow", language)))}
          </p>}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-semibold">
          <Link href="/login?from=chat" onClick={onSignIn} className="inline-flex min-h-11 items-center rounded-[10px] bg-primary px-4 text-primary-foreground hover:bg-primary/90">
            {t("signIn", language)}
          </Link>
          <Link href="/signup?from=chat" onClick={onSignIn} className="inline-flex min-h-11 items-center text-primary hover:underline">
            {t("createAccountLink", language)}
          </Link>
        </div>
      </section>
      <details className="mt-3 rounded-2xl border bg-card px-4 py-1 text-sm leading-6 sm:px-5">
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-primary">{t("sharedPhone", language)}</summary>
        <div className="grid gap-4 pt-1 pb-3 sm:grid-cols-2">
          {[false, true].map((forGood) => (
            <div key={String(forGood)}>
              <p>{t(forGood ? "deleteHereInfo" : "closeHereInfo", language)}</p>
              <Button variant={forGood ? "destructive" : "outline"} className="mt-2 min-h-11" disabled={disabled}
                onClick={() => onLeave(forGood)}>{t(forGood ? "deleteConversation" : "closeHere", language)}</Button>
            </div>
          ))}
          <p className="text-muted-foreground sm:col-span-2">{t("chatNumber", language).replace("{id}", chatReference(chat))}</p>
        </div>
      </details>
    </>
  );
}
