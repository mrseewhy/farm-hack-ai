"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { assignReview } from "@/lib/data/actions/admin";
import { useHydrated } from "@/lib/use-hydrated";

const select = "flex h-11 w-full rounded-xl border border-input bg-background px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Choose who reviews a case, and who takes over once it is overdue. */
export function AssignReview({ assessmentId, staff, me, assignee, backup }: {
  assessmentId: number; staff: Array<{ id: string; name: string; role: string }>; me: string;
  assignee: string | null; backup: string | null;
}) {
  const router = useRouter();
  const [reviewer, setReviewer] = useState(assignee ?? "");
  const [second, setSecond] = useState(backup ?? "");
  // Choices made before the page is ready would silently revert.
  const hydrated = useHydrated();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ error?: string } | null>(null);
  const options = (except: string) => staff.filter(({ id }) => id !== except).map(({ id, name, role }) => (
    <option key={id} value={id}>{name}{id === me ? " (you)" : role === "reviewer" ? " (outside reviewer)" : ""}</option>
  ));

  return (
    <form method="post" onSubmit={async (event) => {
      event.preventDefault();
      setBusy(true);
      setResult(null);
      setResult(await assignReview({
        assessmentId, assignee: reviewer || null, backup: second || null, was: { assignee, backup },
      }).catch(() => ({ error: "Couldn’t save the assignment. Please try again." })));
      setBusy(false);
      router.refresh();
    }}>
      <fieldset disabled={!hydrated} className="min-w-0 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="case-reviewer">Reviewer</Label>
            <select id="case-reviewer" className={select} value={reviewer} onChange={(event) => {
              setReviewer(event.target.value);
              if (!event.target.value || event.target.value === second) setSecond("");
            }}>
              <option value="">Nobody yet</option>
              {options("")}
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="case-backup">Backup</Label>
            <select id="case-backup" className={select} value={second} disabled={!reviewer}
              onChange={(event) => setSecond(event.target.value)}>
              <option value="">Nobody yet</option>
              {options(reviewer)}
            </select>
          </div>
        </div>
        <p className="text-sm text-muted-foreground">If the case becomes overdue, it also appears in the backup’s own list. An outside reviewer can open only the cases assigned to them.</p>
        <Button type="submit" variant="outline" className="h-11 rounded-[10px] px-5 font-semibold" disabled={busy}>
          {busy ? "Saving…" : "Save assignment"}
        </Button>
        {result && (
          <p role={result.error ? "alert" : "status"} className={result.error ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
            {result.error ?? "Assignment saved."}
          </p>
        )}
      </fieldset>
    </form>
  );
}
