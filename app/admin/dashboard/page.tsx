import { isReviewer, isTeam } from "@/lib/roles";
import { reviewDecisionLabel } from "@/lib/review-policy";
import { dueText, duration, PRIORITIES, REASONS } from "@/lib/triage";
import { redirect } from "next/navigation";
import Link from "next/link";
import {
  ArrowRight, ChevronDown, ClipboardCheck, Inbox, MessageSquare, Sprout, Users,
} from "lucide-react";
import { AdminShell } from "@/components/app/admin-shell";
import { GuidanceSignOff } from "@/components/app/guidance-sign-off";
import { AnswerPause } from "@/components/app/answer-pause";
import { ServiceAlerts } from "@/components/app/service-alerts";
import { currentPause } from "@/lib/data/answer-pause";
import { chatReference } from "@/lib/public-id";
import { getRequestSession } from "@/lib/request-session";
import { formatMicroUsd } from "@/lib/cost";
import {
  getAdminOverview, getGuidanceToCheck, getReviewQueue, getAiTelemetrySummary, getServiceStatus, type AiTelemetrySummary, type ServiceStatus,
} from "@/lib/data/actions";

export const metadata = { title: "Admin dashboard | Vunata" };

const metrics = [
  { key: "farmers", label: "Farmers", icon: Users },
  { key: "conversations", label: "Conversations", icon: MessageSquare },
  { key: "cropReports", label: "Photo reports", icon: Sprout },
  { key: "needsReview", label: "Needs review", icon: ClipboardCheck },
] as const;

const panel = "min-w-0 scroll-mt-24 rounded-3xl border bg-card shadow-sm";
const heading = "text-2xl font-semibold tracking-tight text-[#103b29] dark:text-white";
const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Africa/Lagos" });
const pageSize = 5;
type Reports = Awaited<ReturnType<typeof getReviewQueue>>;

function Unavailable({ section }: { section: string }) {
  return <p role="alert" className="p-5 text-sm text-destructive">Couldn’t load {section}. Refresh the page to try again.</p>;
}

const views = { pending: "Pending", mine: "Mine", history: "History" } as const;
type View = keyof typeof views;
const priorityStyle = [
  "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200",
  "bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200",
  "bg-muted",
];

function ReviewQueue({ reports, view, page, outside = false }: { reports: Reports; view: View; page: number; outside?: boolean }) {
  const history = view === "history";
  const overdue = reports.filter(report => report.pending && report.overdue).length;
  const items = reports.filter(report => view === "mine" ? report.mine : report.pending !== history);
  const pages = Math.ceil(items.length / pageSize);
  const current = Math.min(pages || 1, Math.max(1, Number.isSafeInteger(page) ? page : 1));
  const start = (current - 1) * pageSize;
  const linkTo = (number: number) =>
    `/admin/dashboard?queue=${view}&page=${number}#review-queue`;
  const filterStyle = "inline-flex min-h-11 items-center justify-center rounded-[10px] px-4 text-sm font-semibold text-muted-foreground hover:text-primary aria-[current]:bg-primary aria-[current]:text-primary-foreground";

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-6 sm:px-6">
        <div>
          <h2 className={heading}>{outside ? "Cases for you" : "Review queue"}</h2>
          {overdue > 0 && <p className="mt-1 text-sm font-semibold text-destructive">{overdue} overdue</p>}
        </div>
        {!outside && <nav aria-label="Review status" className="flex rounded-xl bg-muted p-1">
          {(Object.keys(views) as View[]).map(key => (
            <Link key={key} href={`/admin/dashboard${key === "pending" ? "" : `?queue=${key}`}#review-queue`}
              className={filterStyle} aria-current={view === key ? "page" : undefined}>{views[key]}</Link>
          ))}
        </nav>}
      </div>
      {items.length === 0 ? (
        <div className="flex flex-col items-center border-t px-5 py-9 text-center">
          <Inbox className="mb-3 size-7 text-primary" aria-hidden />
          <h3 className="font-semibold">{history ? "No completed reviews yet" : view === "mine" ? "Nothing assigned to you" : "No reports waiting for review"}</h3>
          <p className="mt-1 max-w-sm text-sm leading-6 text-muted-foreground">
            {history ? "Reports marked approved or unsafe will appear here." : outside
              ? "Cases appear here when staff assign them to you, and leave when they are closed." : view === "mine"
              ? "Cases you review appear here, and overdue ones you are the backup for."
              : "Uncertain answers, farmer concerns, spreading problems and a sample of other answers appear here when they need a decision."}
          </p>
        </div>
      ) : (
        <ul>
          {items.slice(start, start + pageSize).map(item => {
            const status = item.decision ? reviewDecisionLabel(item.decision) : "Awaiting review";
            return (
              <li key={item.id} className="border-t">
                <Link prefetch={false} href={`/admin/review/${item.chat}?answer=${item.question}`}
                  className="group grid gap-3 px-5 py-4 hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:px-6">
                  <div>
                    <p className="text-sm text-muted-foreground">Conversation {chatReference(item.chat)} · {item.waiting === null ? date.format(item.createdAt) : `Waiting ${duration(item.waiting)}`}</p>
                    <h3 className="mt-1 font-semibold">{item.observedSigns[0] || "Crop report"}</h3>
                    <p className="mt-1 text-sm leading-5">{item.reasons.map(reason => REASONS[reason].label).join(" · ")}</p>
                    {item.possibleCauses.length > 0 && <p className="mt-1 line-clamp-2 text-sm leading-5 text-muted-foreground">{item.possibleCauses.slice(0, 3).join(" · ")}</p>}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-6">
                    <div className="flex flex-col items-start gap-1 sm:items-end">
                      <span className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${priorityStyle[item.priority]}`}>
                        {PRIORITIES[item.priority]}
                      </span>
                      {item.due_in !== null && (
                        <span className={item.overdue ? "text-sm font-semibold text-destructive" : "text-sm text-muted-foreground"}>{dueText(item.due_in)}</span>
                      )}
                      <span className="text-sm text-muted-foreground">{status}</span>
                      {item.pending && !outside && <span className="text-sm text-muted-foreground">
                        {item.assignee_name ?? "Unassigned"}{item.overdue && item.backup_name ? ` · Backup ${item.backup_name}` : ""}
                      </span>}
                    </div>
                    <span className="inline-flex items-center gap-2 text-sm font-semibold text-primary group-hover:underline">
                      View report <ArrowRight className="size-4" aria-hidden />
                    </span>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {pages > 1 && (
        <nav aria-label="Review pages" className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-2 text-sm font-semibold text-primary">
          {current > 1 && <Link className="py-3 hover:underline" href={linkTo(current - 1)}>Previous</Link>}
          <span className="text-muted-foreground">Page {current} of {pages}</span>
          {current < pages && <Link className="py-3 hover:underline" href={linkTo(current + 1)}>Next</Link>}
        </nav>
      )}
    </>
  );
}

const seconds = (ms: number | null) => ms === null ? "—" : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 60_000)} min`;

/** How long people wait for an answer, and when the scheduled jobs last ran. */
function Waiting({ service: { timing, schedules } }: { service: ServiceStatus }) {
  return (
    <div className="mt-5 border-t pt-4 text-sm">
      <h3 className="font-semibold">From Send to an answer on screen</h3>
      <p className="mt-1 text-muted-foreground">{timing.asked} question{timing.asked === 1 ? "" : "s"} in 7 days. {timing.answered} answered, {timing.seen} seen while the page was still open.</p>
      {timing.seen > 0 && <p className="mt-2"><strong>{seconds(timing.visible.half)}</strong> for half of them. <strong>{seconds(timing.visible.slow)}</strong> for the slowest 1 in 20.</p>}
      {timing.answered > 0 && <div className="mt-3 overflow-x-auto"><table className="w-full max-w-lg text-left">
        <thead className="text-muted-foreground"><tr><th className="py-1 pr-4 font-normal">Step</th><th className="py-1 pr-4 font-normal">Half take up to</th><th className="py-1 font-normal">Slowest 1 in 20</th></tr></thead>
        <tbody>{timing.steps.map((step) => <tr key={step.label} className="border-t"><th scope="row" className="py-2 pr-4 font-medium">{step.label}</th><td className="py-2 pr-4 tabular-nums">{seconds(step.half)}</td><td className="py-2 tabular-nums">{seconds(step.slow)}</td></tr>)}</tbody>
      </table></div>}
      <p className="mt-4 text-muted-foreground">Scheduled jobs · {schedules.map(({ label, hours }) => `${label} ${hours === null ? "has not run yet" : hours < 1 ? "ran in the last hour" : `ran ${hours} h ago`}`).join(" · ")}</p>
    </div>
  );
}

function Health({ data, service }: { data: AiTelemetrySummary; service: ServiceStatus | null }) {
  const { queue } = data;
  const stats = [
    ["Assessments", data.total], ["Errors", data.error],
    ["Degraded", `${Math.round(data.degradedRate * 100)}%`], ["Retry queue", queue.queued + queue.running],
    ["Median latency", `${data.p50LatencyMs} ms`], ["95th percentile", `${data.p95LatencyMs} ms`],
    ["Quota failures", data.quotaFailures], ["Safety flags", data.safetyFlagTotal],
    ["Failed photos", data.imageFailureTotal], ["Est. cost", data.estimatedCostMicroUsd ? formatMicroUsd(data.estimatedCostMicroUsd) : "—"],
    ["Cost per assessment", data.estimatedCostMicroUsd ? formatMicroUsd(data.costPerAssessmentMicroUsd) : "—"],
    ["Guest questions", `${data.guests.asked} of ${data.guests.limit}`],
    ["Calls with unknown cost", data.unreportedCalls],
    ["Tokens in / out", `${data.inputTokens.toLocaleString()} / ${data.outputTokens.toLocaleString()}`],
  ] as const;
  return (
    <div className="px-5 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={heading}>AI service health</h2>
        <span className="text-sm text-muted-foreground">Last {data.windowHours} hours</span>
      </div>
      {queue.dead > 0 && <p className="mt-3 text-sm font-semibold text-destructive">Failed retries needing attention · {queue.dead}</p>}
      {data.total === 0 && <p className="mt-3 text-sm text-muted-foreground">No AI assessments recorded in this period.</p>}
      {(data.total > 0 || queue.queued + queue.running > 0 || data.recentIssues.length > 0) && (
        <>
          <dl className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
            {stats.slice(0, 4).map(([label, value]) => (
              <div key={label}>
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="mt-1 text-xl font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <details className="group mt-4 border-t">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 pt-2 text-sm font-semibold text-primary">
              Performance, costs and recent issues <ChevronDown aria-hidden className="size-4 shrink-0 group-open:rotate-180" />
            </summary>
            <dl className="mt-3 grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
              {stats.slice(4).map(([label, value]) => (
                <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="mt-1 font-semibold">{value}</dd></div>
              ))}
            </dl>
            <p className="mt-4 text-sm text-muted-foreground">
              Guests turned away in 7 days · {data.guests.used} had already asked, {data.guests.network} shared a busy connection, {data.guests.full} came after the daily total was reached.
            </p>
            {data.imageBytesOriginal > 0 && (
              <p className="mt-4 text-sm text-muted-foreground">
                Photos downscaled · {data.imageOptimized}. Sent {Math.round(data.imageBytesSent / 1024).toLocaleString()} KB of {Math.round(data.imageBytesOriginal / 1024).toLocaleString()} KB.
              </p>
            )}
            {data.recentIssues.length > 0 && (
              <>
                <h3 className="mt-5 mb-2 font-semibold">Latest issues (all time)</h3>
                <ul className="divide-y text-sm">
                  {data.recentIssues.map(issue => (
                    <li key={issue.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3 text-muted-foreground">
                      <strong className="text-foreground capitalize">{issue.outcome}</strong>
                      <span>{issue.modelUsed ?? issue.modelRequested}</span>
                      <span>{issue.latencyMs} ms</span>
                      {issue.safetyFlagCount > 0 && <span>Safety flags · {issue.safetyFlagCount}</span>}
                      {issue.imageFailed > 0 && <span>Failed photos · {issue.imageFailed}</span>}
                      <time className="sm:ml-auto" dateTime={issue.createdAt.toISOString()}>{issue.createdAt.toLocaleString("en-GB", { timeZone: "Africa/Lagos" })} WAT</time>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </details>
        </>
      )}
      {service && <Waiting service={service} />}
    </div>
  );
}

function GuidanceToCheck({ items }: { items: Awaited<ReturnType<typeof getGuidanceToCheck>> }) {
  return (
    <section aria-label="Guidance to check" className={panel}>
      <h2 className={`${heading} px-5 py-6 sm:px-6`}>Guidance to check</h2>
      {items.length ? <ul>{items.map(item => <GuidanceSignOff key={item.id} item={item} />)}</ul>
        : <p className="border-t px-5 py-6 text-sm text-muted-foreground sm:px-6">Nothing is waiting for you.</p>}
    </section>
  );
}

export default async function AdminDashboard({ searchParams }: PageProps<"/admin/dashboard">) {
  const session = await getRequestSession();
  if (!session) redirect("/login");
  if (!isTeam(session.user.role)) redirect("/chat");

  const { queue, page } = await searchParams;
  if (isReviewer(session.user.role)) {
    const [cases, guidance] = await Promise.all([getReviewQueue(), getGuidanceToCheck()]);
    return (
      <AdminShell title="Your reviews" subtitle="Check the cases and guidance assigned to you. Keep what you read here private.">
        <div className="space-y-6">
          <section id="review-queue" aria-label="Review queue" className={panel}>
            <ReviewQueue reports={cases} view="mine" page={Number(page)} outside />
          </section>
          <GuidanceToCheck items={guidance} />
        </div>
      </AdminShell>
    );
  }
  const [overview, reviews, health, guidance, pause, service] = await Promise.allSettled([
    getAdminOverview(), getReviewQueue(), getAiTelemetrySummary(), getGuidanceToCheck(), currentPause(), getServiceStatus(),
  ]);
  // A failed query should never look like an empty queue or zero activity.
  for (const result of [overview, reviews, health, guidance, pause, service]) {
    if (result.status === "rejected") console.error("Dashboard data unavailable", result.reason);
  }

  return (
    <AdminShell title="Dashboard" subtitle="Follow up on enquiries, review flagged replies and monitor service activity.">
      <div className="space-y-6">
        {pause.status === "rejected" ? <Unavailable section="the pause control" /> : session.user.twoFactorEnabled && (
          <AnswerPause key={pause.value?.id ?? "running"} admin={session.user.role === "admin"} pause={pause.value && {
            id: pause.value.id, reason: pause.value.reason, by: pause.value.pausedBy,
            at: `${pause.value.pausedAt.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" })} WAT`,
          }} />
        )}
        {service.status === "rejected" ? <Unavailable section="service alerts" /> : <ServiceAlerts status={service.value} admin={session.user.role === "admin"} />}
        <section aria-label="Vunata activity" className={panel}>
          {overview.status === "rejected" ? <Unavailable section="activity totals" /> : (
            <dl className="grid grid-cols-2 gap-y-4 py-4 md:grid-cols-4 md:divide-x">
              {metrics.map(({ key, label, icon: Icon }) => (
                <div key={key} className={key === "needsReview" && overview.value[key] > 0
                  ? "border-l-4 border-amber-500 bg-amber-500/10 px-2 sm:px-3 xl:px-5"
                  : "px-3 sm:px-4 xl:px-6"}>
                  <dt className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                    <Icon aria-hidden className="hidden size-[1.125rem] shrink-0 text-primary min-[370px]:block" /> {label}
                  </dt>
                  <dd className="mt-2 font-heading text-3xl leading-none font-semibold tracking-tight tabular-nums">{overview.value[key].toLocaleString()}</dd>
                </div>
              ))}
            </dl>
          )}
        </section>
        {overview.status === "fulfilled" && (
          <Link href="/admin/enquiries" className={`${panel} flex min-h-16 items-center justify-between gap-3 px-5 py-4 font-semibold text-primary hover:bg-muted sm:px-6`}>
            <span>{overview.value.newEnquiries} new {overview.value.newEnquiries === 1 ? "enquiry" : "enquiries"}</span>
            <span className="inline-flex items-center gap-2 text-sm">Open inbox <ArrowRight aria-hidden className="size-4" /></span>
          </Link>
        )}
        <section id="review-queue" aria-label="Review queue" className={panel}>
          {reviews.status === "fulfilled" ?
            <ReviewQueue reports={reviews.value} view={queue === "history" || queue === "mine" ? queue : "pending"} page={Number(page)} /> :
            <Unavailable section="the review queue" />}
        </section>
        {guidance.status === "rejected" ? <Unavailable section="guidance waiting for you" /> :
          guidance.value.length > 0 && <GuidanceToCheck items={guidance.value} />}
        <section id="ai-health" aria-label="AI health" className={panel}>
          {health.status === "fulfilled" ? <Health data={health.value} service={service.status === "fulfilled" ? service.value : null} /> : <Unavailable section="AI health" />}
        </section>
      </div>
    </AdminShell>
  );
}
