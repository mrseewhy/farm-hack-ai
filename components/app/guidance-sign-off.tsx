"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { recordGuidanceReview, type getGuidanceToCheck } from "@/lib/data/actions/admin";
import { useHydrated } from "@/lib/use-hydrated";

type Item = Awaited<ReturnType<typeof getGuidanceToCheck>>[number];
const control = "w-full rounded-xl border border-input bg-background px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** One revision, in full, and the expert's own decision on it. */
export function GuidanceSignOff({ item }: { item: Item }) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ error?: string } | null>(null);
  const field = (name: string) => `${name}-${item.id}`;

  return (
    <li className="space-y-4 border-t px-5 py-5 sm:px-6">
      <div>
        <h3 className="font-semibold wrap-anywhere">{item.problem}</h3>
        <p className="text-sm text-muted-foreground"><span className="capitalize">{item.crop}</span> · Revision {item.revision}
          {item.decision && ` · You ${item.decision === "approved" ? "approved this" : "asked for changes"}`}</p>
      </div>
      <dl className="space-y-3 text-sm leading-relaxed whitespace-pre-line wrap-anywhere">
        {([["Signs", item.signs], ["Distinguishing questions", item.distinguishingQuestions], ["Safe actions", item.approvedActions]] as const).map(([label, text]) => (
          <div key={label}><dt className="font-semibold text-primary">{label}</dt><dd>{text}</dd></div>
        ))}
      </dl>
      <form method="post" className="space-y-4" onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        const form = event.currentTarget;
        const data = new FormData(form);
        setBusy(true);
        setResult(null);
        const saved = await recordGuidanceReview({
          id: item.id, decision: data.get("decision") as "approved" | "changes", notes: String(data.get("notes")),
        }).catch(() => ({ error: "Couldn’t save your decision. Please try again." }));
        if (!saved.error) form.reset();
        setResult(saved);
        setBusy(false);
        router.refresh();
      }}>
        <div className="space-y-2">
          <Label htmlFor={field("decision")}>Your decision</Label>
          <select id={field("decision")} name="decision" required defaultValue="" className={`${control} h-11 max-w-sm`}>
            <option value="" disabled>Choose one</option>
            <option value="approved">Approve this exact text</option>
            <option value="changes">Ask for changes</option>
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor={field("notes")}>What you checked</Label>
          <textarea id={field("notes")} name="notes" required minLength={3} maxLength={2000} rows={3} className={`${control} py-2`} />
        </div>
        <p className="text-sm text-muted-foreground">Your name and today’s date are recorded with this revision. If the text changes, it needs a new decision.</p>
        <Button type="submit" className="h-11 rounded-[10px] px-5 font-semibold" disabled={!hydrated || busy}>
          {busy ? "Saving…" : "Save decision"}
        </Button>
        {result && <p role={result.error ? "alert" : "status"} className={`text-sm ${result.error ? "text-destructive" : "text-muted-foreground"}`}>
          {result.error ?? "Decision saved."}
        </p>}
      </form>
    </li>
  );
}
