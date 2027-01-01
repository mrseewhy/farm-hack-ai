"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { addCost, deleteCost } from "@/lib/data/actions/costs";
import { COST_KINDS, naira, type CostKind } from "@/lib/results";
import { useHydrated } from "@/lib/use-hydrated";

const field = "mt-1 h-11 w-full rounded-xl border bg-background px-3 text-base font-normal";

export function Costs({ entries, canEdit, today }: {
  entries: { id: number; day: string; kind: CostKind; naira: number; minutes: number | null; note: string }[]; canEdit: boolean; today: string;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const form = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ error?: string; text?: string }>({});
  const off = !hydrated || busy;
  async function run(work: () => Promise<{ error?: string }>, done: string) {
    setBusy(true);
    const { error } = await work().catch(() => ({ error: "Couldn’t save this. Please try again." }));
    setNotice(error ? { error } : { text: done });
    setBusy(false);
    router.refresh();
    return !error;
  }
  return (
    <details className="mt-4 border-t pt-2">
      <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-primary">Costs entered</summary>
      {canEdit && <form ref={form} method="post" className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" onSubmit={async (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        if (await run(() => addCost(data), "Cost added.")) form.current?.reset();
      }}>
        <label className="text-sm font-semibold">Date<input className={field} type="date" name="day" required max={today} defaultValue={today} disabled={off} /></label>
        <label className="text-sm font-semibold">Type<select className={field} name="kind" disabled={off}>{Object.entries(COST_KINDS).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
        <label className="text-sm font-semibold">Amount in naira<input className={field} type="number" name="naira" required min={0} step={1} inputMode="numeric" disabled={off} /></label>
        <label className="text-sm font-semibold">Staff minutes (optional)<input className={field} type="number" name="minutes" min={0} step={1} inputMode="numeric" disabled={off} /></label>
        <label className="text-sm font-semibold sm:col-span-2 lg:col-span-3">Note (no names of farmers)<input className={field} name="note" maxLength={200} disabled={off} /></label>
        <Button type="submit" className="min-h-11 self-end" disabled={off}>Add cost</Button>
      </form>}
      {notice.error && <p role="alert" className="mt-3 text-sm text-destructive">{notice.error}</p>}
      {notice.text && <p role="status" className="mt-3 text-sm text-primary">{notice.text}</p>}
      {entries.length ? <ul className="mt-3 divide-y text-sm">{entries.map((entry) => (
        <li key={entry.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
          <span className="text-muted-foreground tabular-nums">{entry.day}</span><strong>{COST_KINDS[entry.kind] ?? entry.kind}</strong><span className="tabular-nums">{naira(entry.naira)}</span>
          {entry.minutes !== null && <span>{entry.minutes} min</span>}
          {entry.note && <span className="min-w-0 wrap-anywhere text-muted-foreground">{entry.note}</span>}
          {canEdit && <Button variant="ghost" className="ml-auto min-h-11 text-destructive" disabled={off} aria-label={`Delete ${COST_KINDS[entry.kind]} ${naira(entry.naira)} on ${entry.day}`}
            onClick={() => { if (window.confirm("Delete this cost?")) run(() => deleteCost(entry.id), "Cost deleted."); }}>Delete</Button>}
        </li>
      ))}</ul> : <p className="mt-3 text-sm text-muted-foreground">Nothing entered yet. Add staff time, transport, messages, hosting and the Google bill.</p>}
    </details>
  );
}
