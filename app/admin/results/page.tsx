import Link from "next/link";
import { AdminShell } from "@/components/app/admin-shell";
import { getServiceResults } from "@/lib/data/actions/costs";
import { COST_KINDS, PERIODS, each, naira, share, wait } from "@/lib/results";
import { Costs } from "./costs";
import { StaffedForm } from "./staffed";

export const metadata = { title: "Results | Vunata" };

const panel = "min-w-0 rounded-3xl border bg-card px-5 py-6 shadow-sm sm:px-6";
const heading = "text-2xl font-semibold tracking-tight text-[#103b29] dark:text-white";
const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "Africa/Lagos" });

type Row = readonly [label: string, value: string, meaning: string];

function Measures({ title, rows, children }: { title: string; rows: readonly Row[]; children?: React.ReactNode }) {
  return (
    <section aria-label={title} className={panel}>
      <h2 className={heading}>{title}</h2>
      <dl className="mt-3 divide-y">
        {rows.map(([label, value, meaning]) => (
          <div key={label} className="grid gap-x-6 gap-y-1 py-3 sm:grid-cols-[1fr_auto]">
            <dt className="font-medium">{label}<span className="block text-sm font-normal text-muted-foreground">{meaning}</span></dt>
            <dd className="text-lg font-semibold tabular-nums sm:text-right">{value}</dd>
          </div>
        ))}
      </dl>
      {children}
    </section>
  );
}

export default async function ResultsPage({ searchParams }: PageProps<"/admin/results">) {
  const { days } = await searchParams;
  const { everyone: all, groups, service, followUp, costs, model, whatsapp, period, entries, canEdit } = await getServiceResults(Number(days));
  const spent = costs.reduce((sum, { naira: amount }) => sum + amount, 0);
  const minutes = costs.reduce((sum, cost) => sum + cost.minutes, 0);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date());
  const perQuestion = each(spent, all.questions);
  const perResolved = each(spent, model.resolved);
  const turnedAway = service.used + service.network + service.full;
  const missing = (["staff", "ai", "storage"] as const).filter((kind) => !costs.some((cost) => cost.kind === kind)).map((kind) => COST_KINDS[kind].toLowerCase());
  return (
    <AdminShell title="Results" subtitle="Who the service helps, where it fails and what it costs. Totals only, with no names or messages.">
      <div className="space-y-6">
        <nav aria-label="Period" className="flex w-fit rounded-xl bg-muted p-1">
          {PERIODS.map((value) => <Link key={value} href={`/admin/results?days=${value}`} aria-current={value === period ? "page" : undefined}
            className="inline-flex min-h-11 items-center rounded-[10px] px-4 text-sm font-semibold text-muted-foreground hover:text-primary aria-[current]:bg-primary aria-[current]:text-primary-foreground">{value} days</Link>)}
        </nav>
        <p className="text-sm text-muted-foreground">{service.since ? `Questions are counted from ${date.format(new Date(service.since))}. Earlier ones are not included.` : "Counting starts with the next question."}</p>

        <Measures title="First answers and access" rows={[
          ["First questions answered", share(all.firstAnswered, all.first), "The AI gave advice. A standard referral message or a failure is not counted."],
          ["Accepted by a reviewer", share(all.firstAccepted, all.first), "Staff approved the answer to the first question. Not every answer is checked."],
          ["Farmer said it helped", share(all.firstHelped, all.first), "Only people with an account are asked. No reply counts as not saying so."],
          ["Guests turned away", String(turnedAway), `${service.used} had already asked, ${service.network} shared a busy connection, ${service.full} came after the daily total.`],
          ["Guest chats saved to an account", share(all.claimed, groups.filter(({ channel }) => channel === "guest").reduce((sum, { questions }) => sum + questions, 0)), "Chats deleted since are not counted as saved."],
          ["Asked again within 7 days", share(all.week, all.weekDue), "Of people whose first question was at least 7 days ago."],
          ["Came back within 30 days", share(all.month, all.monthDue), "Asked again at least a day later. Of people who first asked 30 days ago or more, so use the 90-day view."],
        ]}>
          {groups.length > 0 && <div className="mt-4 overflow-x-auto" tabIndex={0} role="region" aria-label="By channel and language">
            <table className="w-full min-w-[36rem] text-left text-sm">
              <thead className="text-muted-foreground"><tr>{["Channel", "Language", "Questions", "Answered", "First questions", "Accepted", "Asked again in 7 days"].map((name) => <th key={name} className="py-2 pr-4 font-normal">{name}</th>)}</tr></thead>
              <tbody>{groups.map((row) => <tr key={row.channel + row.language} className="border-t tabular-nums">
                <th scope="row" className="py-2 pr-4 font-medium">{row.channel === "guest" ? "Guest" : "Account"}</th><td className="pr-4">{row.language}</td><td className="pr-4">{row.questions}</td>
                <td className="pr-4">{share(row.answered, row.questions)}</td><td className="pr-4">{row.first}</td><td className="pr-4">{share(row.firstAccepted, row.first)}</td><td>{share(row.week, row.weekDue)}</td>
              </tr>)}</tbody>
            </table>
          </div>}
        </Measures>

        <Measures title="Safety" rows={[
          ["Concerns for each 100 answers", service.answers ? ((service.reports / service.answers) * 100).toFixed(1) : "None yet", `${service.reports} concern${service.reports === 1 ? "" : "s"} about ${service.answers} answer${service.answers === 1 ? "" : "s"}.`],
          ["Serious reports", String(service.serious), "Answers a farmer called harmful, or after which the crop got worse."],
          ["Advice withdrawn", String(service.withdrawn), "Answers staff marked unsafe."],
          ["Time to withdraw", wait(service.fix), "Half took this long or less, from the first report, or from the answer if nobody reported it."],
          ["Cases open now", String(service.open), `${service.overdue} overdue. ${service.closed} finished in this period.`],
        ]} />

        <Measures title="Follow-up" rows={[
          ["Replied about their crop", share(followUp.replied, followUp.due), "Of account holders whose last answer is at least 2 days old. The rest did not reply."],
          ["Better", share(followUp.better, followUp.replied), "Of those who replied. This does not show that the advice caused it."],
          ["About the same", share(followUp.same, followUp.replied), ""],
          ["Worse", share(followUp.worse, followUp.replied), "Each of these is also an urgent case."],
          ["Not sure", share(followUp.unknown, followUp.replied), ""],
          ["Had not tried anything", share(followUp.none, followUp.replied), ""],
          ["An adviser visited", share(followUp.visited, followUp.replied), ""],
        ]} />

        <Measures title="WhatsApp, answered by people" rows={[
          ["Completed answers", String(whatsapp.completed), `${whatsapp.referred} of these were sent to an extension officer. ${whatsapp.logged} conversation${whatsapp.logged === 1 ? "" : "s"} recorded.`],
          ["Link opened", String(whatsapp.taps), "Taps on the website’s WhatsApp link. Most taps are not conversations, so never report these as answers."],
          ["Moved to the web chat", String(whatsapp.web), ""],
          ["Ended without an answer", String(whatsapp.silent + whatsapp.stopped), `${whatsapp.silent} stopped replying. ${whatsapp.stopped} asked us to stop.`],
          ["Staff time for each", whatsapp.minutes === null ? "None yet" : `${Math.round(whatsapp.minutes)} min`, "Half took this long or less."],
        ]}>
          <StaffedForm today={today} />
        </Measures>

        <Measures title="Cost" rows={[
          ["Spent", naira(spent), "Everything entered below for this period."],
          ["For each question", perQuestion === null ? "None yet" : naira(perQuestion), `${all.questions} question${all.questions === 1 ? "" : "s"}, answered or not.`],
          ["For each resolved question", perResolved === null ? "None yet" : naira(perResolved), `${model.resolved} had advice and nothing waiting for staff.`],
          ["Staff minutes for each finished case", service.closed ? String(Math.round(minutes / service.closed)) : "None yet", "Use this to agree how many cases a reviewer can take."],
          ["AI estimate", `$${model.dollars.toFixed(model.dollars < 1 ? 4 : 2)}`, `${model.attempts} attempt${model.attempts === 1 ? "" : "s"} for ${model.questions} question${model.questions === 1 ? "" : "s"}. An estimate in dollars, not added to the total.${model.unreported ? ` ${model.unreported} cancelled calls may also be charged.` : ""}`],
        ]}>
          {missing.length > 0 && <p className="mt-3 rounded-xl bg-amber-500/10 p-3 text-sm leading-6">Nothing is entered for {missing.join(", ")} in this period, so the real cost is higher.</p>}
          <Costs entries={entries} canEdit={canEdit} today={today} />
        </Measures>
        <p className="text-sm leading-6 text-muted-foreground">Before you share these with a partner, check that no group is so small that someone could work out who it is.</p>
      </div>
    </AdminShell>
  );
}
