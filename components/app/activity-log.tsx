import Link from "next/link";
import {
  ArrowLeft, BookOpen, CheckCheck, ChevronRight, History, Inbox,
  MessagesSquare, Search, ShieldCheck, SlidersHorizontal, UserRound, X,
} from "lucide-react";
import { aboutAnswer, aboutChat, categories, categoryFor } from "@/lib/data/activity";
import { chatReference } from "@/lib/public-id";
import type { activityFeed } from "@/lib/data/activity-feed";
import { t } from "@/lib/i18n";
import { AdminShell } from "./admin-shell";

const icons = { people: UserRound, account: UserRound, chat: MessagesSquare, enquiries: Inbox, reviews: ShieldCheck, guidance: BookOpen };
const control = "min-h-11 min-w-0 w-full rounded-xl border bg-background px-3 text-base sm:text-sm focus-visible:outline-2 focus-visible:outline-primary";
const link = "inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary hover:underline";
const references: Record<string, string> = { enquiry_status: "Enquiry", enquiry_sent: "Enquiry", delete_enquiry: "Enquiry", plan_enquiry: "Enquiry" };
const chats: readonly string[] = ["question", ...aboutAnswer, ...aboutChat];

export function ActivityLog({ feed }: { feed: Awaited<ReturnType<typeof activityFeed>> }) {
  const { staff, admin, platform, page, rows, days, query, category, actor } = feed;
  const lang = staff ? "English" : feed.language;
  const text = (key: string) => t(key, lang);
  const locale = { English: "en-GB", Yoruba: "yo", Igbo: "ig", Hausa: "ha" }[lang];
  const date = new Intl.DateTimeFormat(locale, { timeZone: "Africa/Lagos", dateStyle: "long" });
  const time = new Intl.DateTimeFormat(locale, { timeZone: "Africa/Lagos", timeStyle: "medium", hourCycle: "h23" });
  const path = staff ? "/admin/activity" : "/profile/activity";
  const mine = admin && !platform;
  const base = mine ? path + "?view=mine" : path;
  function url(changes: Record<string, string>) {
    const params = new URLSearchParams();
    const options = { view: mine ? "mine" : "", user: actor, q: query, category, days: String(days), ...changes };
    for (const [key, value] of Object.entries(options)) if (value) params.set(key, value);
    return path + "?" + params;
  }
  const clear = !!(query || actor || category || days !== 365 || page > 1);
  const body = (
    <section className="min-w-0 overflow-hidden rounded-3xl border bg-card shadow-sm" aria-label={platform ? "Platform activity" : text("myActivity")}>
      {admin && (
        <nav aria-label="Activity views" className="flex gap-5 border-b px-4 sm:gap-7 sm:px-7">
          {([["Platform activity", path, platform], ["My activity", path + "?view=mine", mine]] as const).map(([label, href, current]) => (
            <Link key={label} href={href} aria-current={current ? "page" : undefined}
              className="flex min-h-14 items-center border-b-2 border-transparent text-sm font-semibold text-muted-foreground hover:text-primary aria-[current]:border-primary aria-[current]:text-primary sm:text-base">
              {label}
            </Link>
          ))}
        </nav>
      )}
      <div className="space-y-3 px-4 py-5 sm:px-7 sm:py-6">
        <form action={path} method="get" key={url({})} className="grid min-w-0 gap-3 sm:grid-cols-[1fr_1fr_auto]">
          {mine && <input type="hidden" name="view" value="mine" />}
          {platform && (actor ? (
            <div className="flex min-w-0 items-center justify-between gap-3 rounded-xl bg-muted px-3 sm:col-span-3">
              <input type="hidden" name="user" value={actor} />
              <span className="min-w-0 py-2 text-sm font-semibold wrap-anywhere">{feed.selected || "Account · " + actor.slice(-8)}</span>
              <Link href={url({user: ""})} className={link} aria-label="Remove user filter"><X className="size-4" /></Link>
            </div>
          ) : (
            <label className="relative flex min-w-0 items-center sm:col-span-3">
              <Search aria-hidden className="absolute left-3.5 size-4 text-muted-foreground" />
              <input name="q" type="search" maxLength={160} defaultValue={query} placeholder="Search by name or email"
                className={control + " pl-10"} aria-label="Search by name or email" />
            </label>
          ))}
          <select className={control} name="category" aria-label={text("activityAll")} defaultValue={category}>
            <option value="">{text("activityAll")}</option>
            {Object.keys(categories).filter(k => staff || !["people","reviews","guidance"].includes(k)).map(k =>
              <option key={k} value={k}>{text("activity_" + k)}</option>)}
          </select>
          <select className={control} name="days" aria-label={text("activityPeriod")} defaultValue={days}>
            {[1, 7, 30, 365].map(n => <option value={n} key={n}>{text("activityDays" + n)}</option>)}
          </select>
          <button className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90">
            <SlidersHorizontal aria-hidden className="size-4" />{text("activityFilter")}
          </button>
        </form>
        {clear && <Link className={link} href={base}><X className="size-4" aria-hidden />{text("activityClear")}</Link>}
      </div>
      {!rows.length && (
        <div className="border-t px-6 py-14 text-center">
          <History className="mx-auto mb-4 size-8 text-primary" aria-hidden />
          <h2 className="text-xl font-semibold">{text("activityEmpty")}</h2>
          {!clear && <p className="mt-2 text-muted-foreground">{text("activityEmptyHint")}</p>}
        </div>
      )}
      <ol className="divide-y">
        {rows.map((row, index) => {
          const kind = categoryFor(row.action);
          const Icon = kind ? icons[kind] : CheckCheck;
          const day = date.format(row.at);
          const ref = kind === "guidance" ? "Article" : references[row.action];
          return (
            <li key={row.id}>
              {(!index || date.format(rows[index - 1].at) !== day) && (
                <h2 className="border-y bg-sidebar px-4 py-3 text-sm font-semibold sm:px-7">{day}</h2>
              )}
              <div className="flex gap-3 px-4 py-5 sm:items-center sm:gap-4 sm:px-7">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-primary sm:size-11">
                  <Icon className="size-5" aria-hidden />
                </span>
                <div className="grid min-w-0 flex-1 gap-2 sm:flex sm:items-center sm:justify-between sm:gap-5">
                  <div className="min-w-0 wrap-anywhere">
                    <p className="font-semibold">{kind ? text("activity_" + row.action) : text("activityTitle")}</p>
                    {platform && (row.actor ? (
                      <Link href={url({user:row.actor,q:""})} className="mt-1 block text-sm text-primary underline-offset-4 hover:underline">
                        <span className="font-semibold">{row.name || "Former account · " + row.actor.slice(-8)}</span>
                        <span className="ml-2 rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium capitalize">{row.role}</span>
                        <span className="mt-1 block text-muted-foreground">{row.email}</span>
                      </Link>
                    ) : <p className="text-sm text-muted-foreground">Former account</p>)}
                    {row.subject && <p className="mt-1 text-sm text-muted-foreground">Affected account · {row.subject}</p>}
                    {staff && row.targetId && (ref || chats.includes(row.action)) && <p className="mt-1 text-xs text-muted-foreground">
                      {ref ? `${ref} #${row.targetId}` : row.chat ? `Chat ${chatReference(row.chat)}` : "Deleted chat"}
                    </p>}
                  </div>
                  <time dateTime={row.at.toISOString()} className="shrink-0 text-sm whitespace-nowrap text-muted-foreground tabular-nums">
                    {time.format(row.at)} WAT
                  </time>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      {(page > 1 || feed.more) && <nav className="flex items-center justify-between gap-3 border-t px-4 py-3 sm:px-7">
        {page > 1 && <Link href={url({page:String(page-1)})} className={link}><ArrowLeft className="size-4" />{text("activityNewer")}</Link>}
        {feed.more && <Link href={url({page:String(page+1)})} className={link+" ml-auto"}>{text("activityOlder")}<ChevronRight className="size-4" /></Link>}
      </nav>}
    </section>
  );
  if (staff) return (
    <AdminShell title={admin ? "Activity" : "My activity"} subtitle={platform ? "Find activity by account, type or date. Select a name to see that person’s history." : text("activityIntro")}>
      {body}
    </AdminShell>
  );
  return (
    <>
      <Link className={link} href="/profile"><ArrowLeft className="size-4" aria-hidden />{text("activityBack")}</Link>
      <h1 className="mt-3 text-4xl font-semibold tracking-tight sm:text-5xl">{text("myActivity")}</h1>
      <p className="mt-3 mb-8 max-w-xl leading-relaxed text-muted-foreground">{text("activityIntro")}</p>
      {body}
    </>
  );
}
