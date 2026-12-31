"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { recordCaseUpdate } from "@/lib/data/actions/admin";
import { contactLabel, visitLabel } from "@/lib/review-policy";
import type { CaseUpdateInput } from "@/lib/data/validation/case";
import { useHydrated } from "@/lib/use-hydrated";

const field = "flex h-11 w-full rounded-xl border border-input bg-background px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Record a contact attempt, visit decision and next check, or close the case. */
export function CaseUpdateForm({ assessmentId, seenUpdateId, seenReviewId, permission, visit: lastVisit, today, latest }: {
  assessmentId: number; seenUpdateId: number; seenReviewId: number; permission: boolean;
  visit: CaseUpdateInput["visit"];
  /** The dates a next check may fall on. */
  today: string; latest: string;
}) {
  const router = useRouter();
  const [contact, setContact] = useState<CaseUpdateInput["contact"]>("none");
  const [visit, setVisit] = useState<CaseUpdateInput["visit"] | null>(null);
  const [close, setClose] = useState(false);
  const [nextCheck, setNextCheck] = useState("");
  const [note, setNote] = useState("");
  // Choices made before the page is ready would silently revert.
  const hydrated = useHydrated();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ error?: string } | null>(null);

  return (
    <form method="post" onSubmit={async (event) => {
      event.preventDefault();
      setBusy(true);
      setResult(null);
      const saved = await recordCaseUpdate({
        assessmentId, contact: permission ? contact : "none", visit: visit ?? lastVisit, close,
        nextCheck: close ? null : nextCheck, note, seenUpdateId, seenReviewId, seenPermission: permission,
      }).catch(() => ({ error: "Couldn’t save this entry. Please try again." }));
      if (!saved.error) {
        setContact("none");
        setVisit(null);
        setClose(false);
        setNextCheck("");
        setNote("");
      }
      setResult(saved);
      setBusy(false);
      router.refresh();
    }}>
      <fieldset disabled={!hydrated} className="min-w-0 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="case-contact">Contact</Label>
            <select id="case-contact" className={field} value={permission ? contact : "none"} disabled={!permission}
              onChange={(event) => setContact(event.target.value as CaseUpdateInput["contact"])}>
              {(["none", "reached", "failed"] as const).map((value) => <option key={value} value={value}>{contactLabel(value)}</option>)}
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="case-visit">Field visit</Label>
            <select id="case-visit" className={field} value={visit ?? lastVisit}
              onChange={(event) => setVisit(event.target.value as CaseUpdateInput["visit"])}>
              {(["undecided", "not_needed", "planned", "done"] as const).map((value) => <option key={value} value={value}>{visitLabel(value)}</option>)}
            </select>
          </div>
        </div>
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium">
          <input type="checkbox" checked={close} onChange={(event) => setClose(event.target.checked)} className="size-5 shrink-0 accent-primary" />
          Close this case{permission && " and delete the farmer’s number"}
        </label>
        {!close && (
          <div className="space-y-2">
            <Label htmlFor="case-next">Next check</Label>
            <input id="case-next" type="date" required min={today} max={latest} value={nextCheck}
              onChange={(event) => setNextCheck(event.target.value)} className={`${field} max-w-sm`} />
          </div>
        )}
        <div className="space-y-2">
          <Label htmlFor="case-note">What happened</Label>
          <textarea id="case-note" aria-describedby="case-note-help" required minLength={3} maxLength={2000} rows={3}
            value={note} onChange={(event) => setNote(event.target.value)}
            className="w-full rounded-xl border border-input bg-background px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          <p id="case-note-help" className="text-sm text-muted-foreground">For staff only. Do not copy the farmer’s number here.</p>
        </div>
        <Button type="submit" variant="outline" className="h-11 rounded-[10px] px-5 font-semibold" disabled={busy}>
          {busy ? "Saving…" : close ? "Close case" : "Save follow-up"}
        </Button>
        {result && (
          <p role={result.error ? "alert" : "status"} className={result.error ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
            {result.error ?? "Follow-up saved."}
          </p>
        )}
      </fieldset>
    </form>
  );
}
