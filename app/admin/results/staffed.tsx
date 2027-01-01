"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { addStaffedAnswer } from "@/lib/data/actions/costs";
import { STAFFED_LANGUAGES, STAFFED_RESULTS } from "@/lib/results";
import { useHydrated } from "@/lib/use-hydrated";

const field = "mt-1 h-11 w-full rounded-xl border bg-background px-3 text-base font-normal";

/** Write down a WhatsApp question once it has ended. */
export function StaffedForm({ today }: { today: string }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const form = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ error?: string; text?: string }>({});
  return (
    <details className="mt-4 border-t pt-2">
      <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-primary">Record a WhatsApp question</summary>
      <p className="my-2 max-w-2xl text-sm leading-6">Do this when the conversation ends. Never write the grower’s number, name or words here. One question is one entry, even if it took several messages.</p>
      <form ref={form} method="post" aria-label="Record a WhatsApp question" onSubmit={async (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        setBusy(true);
        const { error } = await addStaffedAnswer(data).catch(() => ({ error: "Couldn’t save this. Please try again." }));
        setNotice(error ? { error } : { text: "Recorded." });
        if (!error) form.current?.reset();
        setBusy(false);
        router.refresh();
      }}>
        <fieldset disabled={!hydrated || busy} className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm font-semibold">Date<input className={field} type="date" name="day" required max={today} defaultValue={today} /></label>
          <label className="text-sm font-semibold">Language<select className={field} name="language">{STAFFED_LANGUAGES.map((name) => <option key={name}>{name}</option>)}</select></label>
          <label className="text-sm font-semibold">How it ended<select className={field} name="result">{Object.entries(STAFFED_RESULTS).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
          <label className="text-sm font-semibold">Minutes it took you<input className={field} type="number" name="minutes" required min={0} max={1440} step={1} inputMode="numeric" /></label>
          <label className="text-sm font-semibold sm:col-span-2">Web chat number, if they gave one<input className={field} name="reference" maxLength={40} placeholder="A1B2-C3D4" autoComplete="off" /></label>
          <div className="text-sm sm:col-span-2">
            <label className="flex min-h-11 items-center gap-3"><input type="checkbox" name="confirmed" className="size-5 shrink-0 accent-primary" />They described the question in that chat, so it is theirs</label>
            <label className="flex min-h-11 items-center gap-3"><input type="checkbox" name="agreed" required className="size-5 shrink-0 accent-primary" />They agreed to get help on WhatsApp</label>
          </div>
          <Button type="submit" className="min-h-11 sm:w-fit">Record it</Button>
        </fieldset>
      </form>
      {notice.error && <p role="alert" className="mt-3 text-sm text-destructive">{notice.error}</p>}
      {notice.text && <p role="status" className="mt-3 text-sm text-primary">{notice.text}</p>}
    </details>
  );
}
