"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useHydrated } from "@/lib/use-hydrated";
import { statuses } from "@/lib/enquiries";
import { updateEnquiry } from "@/lib/data/actions/admin";

export function EnquiryStatus({ id, status }: { id: number; status: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const hydrated = useHydrated();
  const [notice, setNotice] = useState("");
  return (
    <div className="flex flex-wrap items-center gap-3">
      <label className="flex items-center gap-3 text-sm font-semibold">Status
        <select value={status} disabled={!hydrated || pending} className="h-11 rounded-xl border bg-background px-3 text-base font-normal"
          onChange={event => {
            const value = event.target.value;
            setNotice("");
            start(async () => {
              try {
                const saved = await updateEnquiry(id, status, value);
                setNotice(saved ? "Status updated." : "This enquiry changed. Check its latest status.");
                router.refresh();
              } catch {
                setNotice("Couldn’t update the status. Try again.");
              }
            });
          }}>
          {Object.entries(statuses).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select>
      </label>
      <span className="text-sm text-muted-foreground" role="status">{pending ? "Updating…" : notice}</span>
    </div>
  );
}
