"use client";

import { useEffect, useRef, useState } from "react";
import { Flag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { t } from "@/lib/i18n";
import type { Language } from "@/lib/preferences";
import { ContactPermission } from "@/components/app/contact-permission";
import { reportAnswer } from "@/lib/data/actions/report";
import { useHydrated } from "@/lib/use-hydrated";
import { reportReasons } from "@/lib/data/validation/report";

const reasonLabel = { harmful: "reportHarmful", worse: "reportWorse", wrong: "reportWrong", unclear: "reportUnclear" } as const;

/** Lets a grower raise a concern about one answer. Every field is optional. */
export function ReportAnswer({ messageId, reported, withdrawn, permission, language }: {
  messageId: string; reported: boolean; withdrawn: boolean; language: Language;
  permission: { method: "call" | "whatsapp"; ending: string } | null;
}) {
  const hydrated = useHydrated();
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const thanks = useRef<HTMLParagraphElement>(null);
  const id = `report-${messageId}`;
  const contact = <ContactPermission messageId={messageId} saved={permission} language={language} />;

  // The form disappears once sent, so move keyboard focus to the result.
  useEffect(() => { if (sent) thanks.current?.focus(); }, [sent]);

  if (reported || sent) {
    return (
      <>
        <p ref={thanks} role="status" tabIndex={-1} className="mt-3 text-sm text-muted-foreground outline-none">
          {t("reportSent", language)}
        </p>
        {contact}
      </>
    );
  }

  return (
    <>
    {withdrawn && contact}
    <div className="mt-3">
      <Button type="button" size="sm" variant="ghost" disabled={!hydrated} aria-expanded={open} aria-controls={id}
        className="h-auto min-h-11 whitespace-normal rounded-xl px-3 font-semibold text-muted-foreground"
        onClick={() => { setOpen(!open); setFailed(false); }}>
        <Flag aria-hidden className="size-4" />{t("reportTitle", language)}
      </Button>
      {open && (
        <form id={id} className="mt-2 space-y-4 rounded-xl border p-4"
          onSubmit={async (event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            setBusy(true);
            setFailed(false);
            const reason = reportReasons.find((value) => value === form.get("reason")) ?? null;
            const result = await reportAnswer({ messageId, reason, details: String(form.get("details") ?? "") })
              .catch(() => ({ ok: false }));
            setBusy(false);
            if (result.ok) setSent(true);
            else setFailed(true);
          }}>
          <p className="font-medium text-foreground">{t("reportUrgent", language)}</p>
          <fieldset disabled={busy}>
            <legend className="font-semibold text-foreground">{t("reportReason", language)}</legend>
            {reportReasons.map((reason) => (
              <label key={reason} className="flex min-h-11 cursor-pointer items-center gap-3">
                <input type="radio" name="reason" value={reason} className="size-5 shrink-0 accent-primary" />
                {t(reasonLabel[reason], language)}
              </label>
            ))}
          </fieldset>
          <div>
            <Label htmlFor={`${id}-details`}>{t("reportDetails", language)}</Label>
            <Textarea id={`${id}-details`} name="details" maxLength={1000} disabled={busy} className="mt-2 h-24" />
          </div>
          {failed && <p role="alert" className="text-destructive">{t("reportError", language)}</p>}
          <Button type="submit" disabled={busy} className="h-auto min-h-11 w-full whitespace-normal">
            {t(busy ? "submitting" : "reportSend", language)}
          </Button>
        </form>
      )}
    </div>
    </>
  );
}
