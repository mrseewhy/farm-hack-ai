import Link from "next/link";
import { ChevronDown, Inbox, Mail } from "lucide-react";
import { AdminShell } from "@/components/app/admin-shell";
import { getEnquiries } from "@/lib/data/actions/admin";
import { PARTNER_STAGES, REPLY_HOURS, pilotFields, statuses, topics, type Status, type Topic } from "@/lib/enquiries";
import { naira, wait } from "@/lib/results";
import { EnquiryPlan } from "./plan";
import { DeleteEnquiry } from "./delete";
import { EnquiryStatus } from "./status";

export const metadata = { title: "Enquiries | Vunata" };

const date = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos",
});

export default async function Enquiries({ searchParams }: PageProps<"/admin/enquiries">) {
  const params = await searchParams;
  const { rows, counts, current, pages, status, people, stages, canDelete } = await getEnquiries(
    typeof params.status === "string" ? params.status : "all", Number(params.page)
  );
  const link = (value: string, page = 1) => `/admin/enquiries?status=${value}&page=${page}`;
  return (
    <AdminShell title="Enquiries" subtitle="Read messages from the website, follow up by email and track each enquiry.">
      <section aria-label="Partners" className="mb-6 rounded-3xl border bg-card px-5 py-5 shadow-sm sm:px-7">
        <h2 className="text-xl font-semibold tracking-tight">Partners and replies</h2>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">Check this each week. Reply to every new enquiry within {REPLY_HOURS / 24} days. {counts.reply === null ? "" : `Half had a first reply within ${wait(counts.reply)} over the last 30 days.`}</p>
        {stages.length > 0 && <dl className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[["Not started", stages.find(({ stage }) => !stage)?.partners ?? 0], ...Object.entries(PARTNER_STAGES).map(([key, label]) => [label, stages.find(({ stage }) => stage === key)?.partners ?? 0]),
            ["Money received", naira(stages.reduce((sum, { paid }) => sum + paid, 0))], ["Cases agreed", stages.filter(({ stage }) => stage && stage !== "declined").reduce((sum, { cases }) => sum + cases, 0)]]
            .map(([label, value]) => <div key={label}><dt className="text-sm text-muted-foreground">{label}</dt><dd className="text-lg font-semibold tabular-nums">{value}</dd></div>)}
        </dl>}
      </section>
      <section aria-label="Contact inbox" className="rounded-3xl border bg-card shadow-sm">
        <nav aria-label="Filter enquiries" className="grid grid-cols-2 gap-2 border-b p-3 sm:flex sm:flex-wrap sm:p-6">
          {Object.entries({ all: "All", action: "Needs action", ...statuses }).map(([value, label]) => (
            <Link key={value} href={link(value)} aria-current={value === status ? "page" : undefined}
              className="flex min-h-11 items-center justify-center gap-2 rounded-xl px-1 text-sm sm:px-3 font-semibold hover:bg-muted aria-[current]:bg-primary aria-[current]:text-primary-foreground">
              {label} <span className="tabular-nums opacity-85">{counts[value]}</span>
            </Link>
          ))}
        </nav>
        {!rows.length && (
          <div className="px-6 py-16 text-center">
            <Inbox className="mx-auto mb-4 size-8 text-primary" aria-hidden />
            <h2 className="text-xl font-semibold">{counts.all ? "No messages with this status" : "No enquiries yet"}</h2>
            <p className="mt-2 text-muted-foreground">{counts.all ? "Choose another filter to see more messages." : "New messages from the Contact page will appear here."}</p>
          </div>
        )}
        <div className="divide-y">
          {rows.map(row => {
            const topic = topics[row.topic as Topic];
            const details = pilotFields.filter(field => row[field.key]);
            return (
              <details key={row.id} className="group wrap-anywhere px-5 py-1 sm:px-7">
                <summary className="flex cursor-pointer list-none items-center gap-3 py-5 [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-semibold">{row.name}</span>
                      <span className="rounded-lg bg-muted px-2 py-1 text-xs font-semibold text-primary group-open:hidden">{statuses[row.status as Status]}</span>
                    </span>
                    <span className="mt-1 block text-sm leading-6 text-muted-foreground">{topic} · {date.format(new Date(row.createdAt))} WAT</span>
                    <span className="mt-1 block text-sm">
                      {(row.late || row.due) && <strong className="text-destructive">{row.late ? "Reply overdue" : "Next step due"} · </strong>}
                      {row.ownerName ?? "No owner"}{row.nextOn ? ` · ${row.nextStep}, ${row.nextOn}` : ""}{row.stage ? ` · ${PARTNER_STAGES[row.stage]}` : ""}
                    </span>
                    <span className="mt-2 line-clamp-1 text-sm group-open:hidden">{row.message}</span>
                  </span>
                  <ChevronDown className="size-5 shrink-0 text-primary group-open:rotate-180" aria-hidden />
                </summary>
                <div className="pb-6">
                  <div className="space-y-5 rounded-2xl bg-sidebar p-4 leading-relaxed sm:p-6">
                    {details.length > 0 && <dl className="grid gap-4 border-b pb-5 sm:grid-cols-2">
                      {details.map(({ key, label }) => <div key={key}>
                        <dt className="text-sm font-semibold text-muted-foreground">{label}</dt>
                        <dd>{row[key]}</dd>
                      </div>)}
                    </dl>}
                    <p className="whitespace-pre-wrap">{row.message}</p>
                    <a href={`mailto:${row.email}?subject=${encodeURIComponent("Vunata — " + topic)}`} className="inline-flex max-w-full min-h-11 items-center gap-2 font-semibold text-primary hover:underline">
                      <Mail aria-hidden className="size-4 shrink-0" /><span className="min-w-0 wrap-anywhere">{row.email}</span>
                    </a>
                  </div>
                  <div className="mt-5"><EnquiryStatus id={row.id} status={row.status} /></div>
                  <EnquiryPlan enquiry={row} people={people} />
                  {canDelete && <DeleteEnquiry id={row.id} email={row.email} />}
                </div>
              </details>
            );
          })}
        </div>
        {pages > 1 && <nav aria-label="Enquiry pages" className="flex flex-wrap items-center justify-between gap-3 border-t p-5 text-sm font-semibold text-primary">
          {current > 1 && <Link href={link(status, current - 1)}>Previous</Link>}
          <span className="text-muted-foreground">Page {current} of {pages}</span>
          {current < pages && <Link href={link(status, current + 1)}>Next</Link>}
        </nav>}
      </section>
    </AdminShell>
  );
}
