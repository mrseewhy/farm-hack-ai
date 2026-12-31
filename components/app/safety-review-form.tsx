"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { recordSafetyReview } from "@/lib/data/actions/admin";
import type { ReviewInput } from "@/lib/data/validation/review";
import { useHydrated } from "@/lib/use-hydrated";

type Decision = ReviewInput["decision"];
const area = "w-full rounded-xl border border-input bg-background px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * Staff decision on one answer. The private notes and the farmer's correction
 * are separate fields. The server applies every rule again and audits the result.
 */
export function SafetyReviewForm({ assessmentId, seenReviewId, seenReportId, withdrawn, correction, restore, language }: {
  assessmentId: number; seenReviewId: number; seenReportId: number;
  withdrawn: boolean;
  /** What the farmer sees now, in place of withdrawn advice. */
  correction: string;
  /** Who asked to restore this advice, if someone has. */
  restore: "mine" | "other" | null;
  language: string | null;
}) {
  const router = useRouter();
  const [picked, setPicked] = useState<Decision | null>(null);
  const [notes, setNotes] = useState("");
  // Null until edited, so an untouched field follows the saved correction.
  const [draft, setDraft] = useState<string | null>(null);
  const [result, setResult] = useState<{ error?: string } | null>(null);
  // Choices made before the page is ready would silently revert.
  const hydrated = useHydrated();
  const [busy, setBusy] = useState(false);

  const options: Array<[Decision, string]> = withdrawn ? [
    ["unsafe", "Unsafe — keep it withdrawn"],
    ["needs_follow_up", "Needs follow-up — keep it withdrawn"],
    ...(restore === "other" ? [["approved", "Approve and restore the advice"] as [Decision, string]] : []),
    ...(restore === null ? [["reinstate_requested", "Ask to restore the advice"] as [Decision, string]] : []),
  ] : [
    ["approved", "Approved — safe and usable"],
    ["needs_follow_up", "Needs follow-up"],
    ["unsafe", "Unsafe — must not be shown"],
  ];
  // The choices change once a decision is saved.
  const decision = options.find(([value]) => value === picked)?.[0] ?? options[0][0];

  return (
    <form
      method="post"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setResult(null);
        const saved = await recordSafetyReview({
          assessmentId, decision, notes, seenReviewId, seenReportId,
          correction: decision === "unsafe" ? draft ?? correction : "",
        }).catch(() => ({ error: "Couldn’t save the review. Please try again." }));
        if (!saved.error) {
          setNotes("");
          setDraft(null);
          setPicked(null);
        }
        setResult(saved);
        setBusy(false);
        router.refresh();
      }}
    >
      <fieldset disabled={!hydrated} className="min-w-0 space-y-4">
        {restore && (
          <p className="text-sm font-medium">
            {restore === "mine"
              ? "You asked to restore this advice. Another staff member must approve it."
              : "A colleague asked to restore this advice. Check it yourself before approving."}
          </p>
        )}
        <div className="space-y-2">
          <Label htmlFor="review-decision">Decision</Label>
          <select
            id="review-decision"
            value={decision}
            onChange={(event) => setPicked(event.target.value as Decision)}
            className="flex h-11 w-full max-w-sm rounded-xl border border-input bg-background px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        {decision === "unsafe" && (
          <div className="space-y-2">
            <Label htmlFor="review-correction">Correction for the farmer (optional)</Label>
            <textarea
              id="review-correction"
              aria-describedby="review-correction-help"
              value={draft ?? correction}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={2000}
              rows={4}
              className={area}
            />
            <p id="review-correction-help" className="text-sm text-muted-foreground">
              The farmer sees this in the chat in place of the advice. {language && `Write it in ${language}. `}
              Say what to stop, what to do now and who can help. Do not give pesticide products or amounts.
            </p>
          </div>
        )}
        <div className="space-y-2">
          <Label htmlFor="review-notes">Private notes</Label>
          <textarea
            id="review-notes"
            aria-describedby="review-notes-help"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            required
            minLength={3}
            maxLength={2000}
            rows={3}
            className={area}
          />
          <p id="review-notes-help" className="text-sm text-muted-foreground">
            For staff only. Say what you checked and why you decided this.
          </p>
        </div>
        <Button type="submit" className="h-11 rounded-[10px] px-5 font-semibold" disabled={busy}>
          {busy ? "Saving…" : "Save review"}
        </Button>
        {result && (
          <p role={result.error ? "alert" : "status"} className={result.error ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
            {result.error ?? "Review saved."}
          </p>
        )}
      </fieldset>
    </form>
  );
}
