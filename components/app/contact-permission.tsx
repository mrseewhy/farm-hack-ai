"use client";

import { useEffect, useRef, useState } from "react";
import { Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { agreeToContact, stopContact } from "@/lib/data/actions/case";
import { contactMethods } from "@/lib/data/validation/case";
import { t } from "@/lib/i18n";
import { useHydrated } from "@/lib/use-hydrated";
import type { Language } from "@/lib/preferences";

type Permission = { method: "call" | "whatsapp"; ending: string };
const label = { call: "contactCall", whatsapp: "contactWhatsapp" } as const;

/** Lets a farmer choose to be called or messaged about one answer, and stop it. */
export function ContactPermission({ messageId, saved, language }: {
  messageId: string; saved: Permission | null; language: Language;
}) {
  const hydrated = useHydrated();
  const [permission, setPermission] = useState(saved);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [changed, setChanged] = useState(false);
  const status = useRef<HTMLParagraphElement>(null);
  const id = `contact-${messageId}`;

  // The control that was used disappears, so move keyboard focus to the result.
  useEffect(() => { if (changed) status.current?.focus(); }, [changed, permission]);

  if (permission) {
    return (
      <div className="mt-3 rounded-xl border p-4">
        <p ref={status} role="status" tabIndex={-1} className="outline-none">
          {t("contactAgreed", language)} {t(label[permission.method], language)} · …{permission.ending}
        </p>
        <Button type="button" variant="outline" disabled={!hydrated || busy}
          className="mt-3 h-auto min-h-11 whitespace-normal rounded-xl px-4"
          onClick={async () => {
            setBusy(true);
            setFailed(false);
            const { ok } = await stopContact(messageId).catch(() => ({ ok: false }));
            setBusy(false);
            setFailed(!ok);
            if (ok) { setPermission(null); setOpen(false); setChanged(true); }
          }}>
          {t("contactStop", language)}
        </Button>
        {failed && <p role="alert" className="mt-2 text-sm text-destructive">{t("noticeError", language)}</p>}
      </div>
    );
  }

  return (
    <div className="mt-3">
      {changed && <p ref={status} role="status" tabIndex={-1} className="mb-2 text-sm text-muted-foreground outline-none">{t("contactStopped", language)}</p>}
      <Button type="button" size="sm" variant="ghost" disabled={!hydrated} aria-expanded={open} aria-controls={id}
        className="h-auto min-h-11 whitespace-normal rounded-xl px-3 font-semibold text-muted-foreground"
        onClick={() => { setOpen(!open); setFailed(false); }}>
        <Phone aria-hidden className="size-4" />{t("contactTitle", language)}
      </Button>
      {open && (
        <form id={id} className="mt-2 space-y-4 rounded-xl border p-4"
          onSubmit={async (event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const method = contactMethods.find((value) => value === form.get("method")) ?? "call";
            setBusy(true);
            setFailed(false);
            const result = await agreeToContact({ messageId, method, contact: String(form.get("contact") ?? "") })
              .catch(() => ({ ok: false, ending: undefined }));
            setBusy(false);
            if (result.ok && result.ending) { setPermission({ method, ending: result.ending }); setChanged(true); }
            else setFailed(true);
          }}>
          <p className="text-foreground">{t("contactInfo", language)}</p>
          <fieldset disabled={busy}>
            <legend className="font-semibold text-foreground">{t("contactHow", language)}</legend>
            {contactMethods.map((method) => (
              <label key={method} className="flex min-h-11 cursor-pointer items-center gap-3">
                <input type="radio" name="method" value={method} defaultChecked={method === "call"} className="size-5 shrink-0 accent-primary" />
                {t(label[method], language)}
              </label>
            ))}
          </fieldset>
          <div>
            <Label htmlFor={`${id}-number`}>{t("contactNumber", language)}</Label>
            <Input id={`${id}-number`} name="contact" type="tel" autoComplete="tel" required maxLength={40} disabled={busy} className="mt-2 h-11" />
          </div>
          {failed && <p role="alert" className="text-destructive">{t("contactError", language)}</p>}
          <Button type="submit" disabled={busy} className="h-auto min-h-11 w-full whitespace-normal">
            {t(busy ? "submitting" : "contactAgree", language)}
          </Button>
        </form>
      )}
    </div>
  );
}
