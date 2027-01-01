"use client";

import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { confirmWithdrawal } from "@/lib/data/actions/case";
import { t } from "@/lib/i18n";
import { useHydrated } from "@/lib/use-hydrated";
import type { Language } from "@/lib/preferences";

/** Asks the farmer to confirm they read a withdrawal, so staff know it arrived. */
export function WithdrawalReceipt({ messageId, reviewId, read, language }: {
  messageId: string; reviewId: string; read: boolean; language: Language;
}) {
  const hydrated = useHydrated();
  const [state, setState] = useState<"idle" | "busy" | "done" | "failed">(read ? "done" : "idle");

  // Opening the chat is recorded apart from confirming. A failure is harmless.
  useEffect(() => {
    if (!read) confirmWithdrawal({ messageId, reviewId, read: false }).catch(() => {});
  }, [messageId, reviewId, read]);

  if (state === "done") {
    return <p role="status" className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
      <Check aria-hidden className="size-4 shrink-0" />{t("noticeRead", language)}
    </p>;
  }
  return (
    <div className="mt-3">
      <Button type="button" variant="outline" disabled={!hydrated || state === "busy"}
        className="h-auto min-h-11 whitespace-normal rounded-xl px-4 font-semibold"
        onClick={async () => {
          setState("busy");
          const { ok } = await confirmWithdrawal({ messageId, reviewId, read: true }).catch(() => ({ ok: false }));
          setState(ok ? "done" : "failed");
        }}>
        {t("noticeConfirm", language)}
      </Button>
      {state === "failed" && <p role="alert" className="mt-2 text-sm text-destructive">{t("noticeError", language)}</p>}
    </div>
  );
}
