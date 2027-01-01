"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { planEnquiry } from "@/lib/data/actions/admin";
import { PARTNER_STAGES, QUALIFIED } from "@/lib/enquiries";
import { useHydrated } from "@/lib/use-hydrated";

const field = "mt-1 h-11 w-full rounded-xl border bg-background px-3 text-base font-normal";

/** Who follows up, what comes next and, for a partner, how far it has got. */
export function EnquiryPlan({ enquiry, people }: {
  enquiry: { id: number; topic: string; owner: string; nextStep: string; nextOn: string | null; stage: string | null; cases: number | null; paidNaira: number | null; decideOn: string | null; plannedAt: string | null };
  people: { id: string; name: string }[];
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ error?: string; text?: string }>({});
  const id = `plan-${enquiry.id}`;
  const label = (name: string, text: string, input: React.ReactNode, wide = false) => (
    <div className={wide ? "sm:col-span-2" : ""}><label htmlFor={`${id}-${name}`} className="text-sm font-semibold">{text}</label>{input}</div>
  );
  const props = (name: string) => ({ id: `${id}-${name}`, name, className: field });
  return (
    <form method="post" aria-label="Follow-up plan" className="mt-5 border-t pt-4" onSubmit={async (event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      setBusy(true);
      const { error } = await planEnquiry(enquiry.id, enquiry.plannedAt, data).catch(() => ({ error: "Couldn’t save this. Please try again." }));
      setNotice(error ? { error } : { text: "Plan saved." });
      setBusy(false);
      if (!error) router.refresh();
    }}>
      <fieldset disabled={!hydrated || busy} className="grid min-w-0 gap-3 sm:grid-cols-2">
        {label("owner", "Owner", <select {...props("owner")} defaultValue={enquiry.owner}><option value="">Nobody yet</option>{people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select>)}
        {label("nextOn", "Do it by", <input {...props("nextOn")} type="date" defaultValue={enquiry.nextOn ?? ""} />)}
        {label("nextStep", "Next step", <input {...props("nextStep")} maxLength={300} defaultValue={enquiry.nextStep} />, true)}
        {enquiry.topic === "pilot" && <>
          {label("stage", "Stage", <select {...props("stage")} aria-describedby={`${id}-help`} defaultValue={enquiry.stage ?? ""}><option value="">Not started</option>{Object.entries(PARTNER_STAGES).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select>)}
          {label("decideOn", "Decide about renewal on", <input {...props("decideOn")} type="date" defaultValue={enquiry.decideOn ?? ""} />)}
          {label("cases", "Cases agreed", <input {...props("cases")} type="number" min={0} step={1} inputMode="numeric" defaultValue={enquiry.cases ?? ""} />)}
          {label("paidNaira", "Money received, in naira", <input {...props("paidNaira")} type="number" min={0} step={1} inputMode="numeric" defaultValue={enquiry.paidNaira ?? ""} />)}
          <p id={`${id}-help`} className="text-sm leading-6 text-muted-foreground sm:col-span-2">Qualified means: {QUALIFIED} Keep the signed agreement somewhere else, because enquiries are deleted after 365 days.</p>
        </>}
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <Button type="submit" className="min-h-11">Save plan</Button>
          {notice.error && <p role="alert" className="text-sm text-destructive">{notice.error}</p>}
          {notice.text && <p role="status" className="text-sm text-primary">{notice.text}</p>}
        </div>
      </fieldset>
    </form>
  );
}
