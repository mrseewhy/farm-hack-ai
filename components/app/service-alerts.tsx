"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { setOperators, takeAlert, type ServiceStatus } from "@/lib/data/actions/service";
import { useHydrated } from "@/lib/use-hydrated";

const when = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" });
const select = "h-11 w-full rounded-xl border bg-background px-3 text-base font-normal";

/** Problems with the service itself, and who deals with them. */
export function ServiceAlerts({ status, admin }: { status: ServiceStatus; admin: boolean }) {
  const { alerts, people, operator, backup } = status;
  const router = useRouter();
  const hydrated = useHydrated();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ error?: string; text?: string }>({});
  const named = (id: string) => people.find((person) => person.id === id)?.name ?? "Nobody";

  async function run(work: () => Promise<{ error?: string }>, done: string) {
    setBusy(true);
    const { error } = await work().catch(() => ({ error: "Couldn’t save this. Please try again." }));
    setNotice(error ? { error } : { text: done });
    setBusy(false);
    router.refresh();
  }

  return (
    <section aria-label="Service alerts" className={`rounded-3xl border bg-card px-5 py-3 shadow-sm sm:px-6 ${alerts.length ? "border-amber-500" : ""}`}>
      {alerts.length > 0 && <>
        <h2 className="flex items-center gap-2 pt-2 text-xl font-semibold"><TriangleAlert aria-hidden className="size-5 text-amber-600" /> Service alerts · {alerts.length}</h2>
        <ul className="mt-2 divide-y">
          {alerts.map((alert) => (
            <li key={alert.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0 flex-1 basis-72 text-sm leading-6">
                <p><strong className={alert.severity === "critical" ? "text-destructive" : ""}>{alert.severity === "critical" ? "Urgent" : "Warning"}</strong> · {alert.message}</p>
                <p className="text-muted-foreground">Since {when.format(alert.since)} WAT · {alert.takenBy ? `${alert.takenBy} is on it` : "Nobody has taken this"}{alert.delivered ? "" : " · Not sent to anyone"}</p>
              </div>
              {!alert.takenBy && <Button variant="outline" className="min-h-11" disabled={!hydrated || busy} onClick={() => run(() => takeAlert(alert.id), "You are on it.")}>I’m on it</Button>}
            </li>
          ))}
        </ul>
      </>}
      <details>
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-primary">Service alerts go to {named(operator)}{backup ? `, then ${named(backup)}` : ""}</summary>
        <p className="my-2 max-w-2xl text-sm leading-6">Vunata checks itself every hour. The operator is emailed about a problem. If it is urgent and nobody presses I’m on it within two hours, the backup is emailed too.</p>
        {admin && <form method="post" key={`${operator}-${backup}`} className="grid gap-3 pb-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          run(() => setOperators(String(data.get("operator")), String(data.get("backup"))), "Saved.");
        }}>
          {([["operator", "Operator", operator], ["backup", "Alert backup", backup]] as const).map(([name, label, value]) => (
            <div key={name} className="space-y-1 text-sm font-semibold"><label htmlFor={`alerts-${name}`}>{label}</label>
              <select id={`alerts-${name}`} name={name} defaultValue={value} disabled={!hydrated || busy} className={select}>
                <option value="">Nobody</option>
                {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
              </select>
            </div>
          ))}
          <Button type="submit" className="min-h-11" disabled={!hydrated || busy}>Save</Button>
        </form>}
      </details>
      {notice.error && <p role="alert" className="pb-3 text-sm text-destructive">{notice.error}</p>}
      {notice.text && <p role="status" className="pb-3 text-sm text-primary">{notice.text}</p>}
    </section>
  );
}
