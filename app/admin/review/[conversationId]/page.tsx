import { isTeam } from "@/lib/roles";
import { UNSPECIFIED_CROP } from "@/lib/crops";
import { chatReference } from "@/lib/public-id";
import { checkLabel } from "@/lib/follow-up";
import { contactLabel, outcomeLabel, reportLabel, reviewDecisionLabel, visitLabel } from "@/lib/review-policy";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import Image from "next/image";
import { auth } from "@/lib/auth";
import Link from "next/link";
import {
  getAdminConversation,
  getSafetyReviews,
} from "@/lib/data/actions/admin";
import { AssignReview } from "@/components/app/assign-review";
import { dueText, duration, MAX_CHECK_DAYS, PRIORITIES, REASONS } from "@/lib/triage";
import { DeleteGuestChat } from "@/components/app/delete-guest-chat";
import { CaseUpdateForm } from "@/components/app/case-update-form";
import type { CaseUpdateInput } from "@/lib/data/validation/case";
import { SafetyReviewForm } from "@/components/app/safety-review-form";
import { AdminShell } from "@/components/app/admin-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ArrowLeft } from "lucide-react";

export const metadata = { title: "Safety review | Vunata" };
const formatTime = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos",
});

// YYYY-MM-DD in Nigeria, some days from now.
const localDay = (days: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" })
  .format(Date.now() + days * 86_400_000);
const formatDay = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });

function ReplyText({ text }: { text: string }) {
  // Only interpret bold labels emitted by our formatter. Everything else stays plain text.
  return <div className="whitespace-pre-wrap">
    {text.split(/(\*\*[^*\n]+\*\*)/g).map((part, i) => i % 2
      ? <strong className="font-semibold text-foreground" key={i}>{part.slice(2, -2)}</strong>
      : part)}
  </div>;
}

type Image = {
  id: string;
};

type AssessmentRecord = NonNullable<Awaited<ReturnType<typeof getAdminConversation>>>["assessments"][number];

/** The recorded facts behind an answer. Nothing here comes from the AI's text. */
function AnswerRecord({ record, citations }: { record: AssessmentRecord; citations: string[] }) {
  const { details, sources } = record;
  const standard = details?.outcome === "fallback";
  const facts = details ? [
    ["Answer", standard ? "Standard message. The farmer did not see any AI advice."
      : details.outcome === "filtered" ? "AI advice, with unsafe parts removed" : "AI advice"],
    ["AI model", !details.modelUsed ? "None was called"
      : details.modelUsed === details.modelRequested ? details.modelUsed
        : `${details.modelUsed} (backup for ${details.modelRequested})`],
    ["Instructions", details.promptVersion],
    ["Crop", details.crop === UNSPECIFIED_CROP ? "Not specified" : details.crop],
    ["Farmer’s description", details.hasText ? "Yes" : "None"],
    ["Photos", details.photos.total ? `${details.photos.examined} of ${details.photos.total} examined` : "None"],
    ["Earlier messages used", String(details.earlierMessages)],
  ] : [["AI model", record.model]];

  return (
    <Card className="mb-6 rounded-3xl shadow-sm sm:[--card-spacing:1.5rem]">
      <CardHeader>
        <CardTitle className="text-xl font-semibold tracking-tight">What informed this answer</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5 text-sm">
        <dl className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="font-semibold text-primary">{label}</dt>
              <dd className="text-muted-foreground wrap-anywhere">{value}</dd>
            </div>
          ))}
        </dl>
        <div>
          <h3 className="mb-1 font-semibold text-primary">Guidance given to the AI</h3>
          {!details ? (
            <p className="text-muted-foreground">
              {citations.length
                ? `${citations.join(", ")}. This answer was saved before revisions were tracked, so the exact text is not known.`
                : "Not recorded. This answer was saved before sources were tracked."}
            </p>
          ) : !sources.length ? (
            <p className="text-muted-foreground">
              {standard ? "None is claimed for a standard message." : "None. This is general AI advice."}
            </p>
          ) : (
            <>
              <p className="mb-3 text-muted-foreground">
                The AI received these as background. This does not show which ones it relied on.
              </p>
              <ul className="space-y-3">
                {sources.map((source) => (
                  <li key={source.id} className="rounded-lg border border-border/70 p-3 wrap-anywhere">
                    <p className="font-semibold">{source.problem}</p>
                    <p className="text-muted-foreground">
                      Revision {source.revision}
                      {source.status === "published" ? "" : ` (now ${source.status})`} ·{" "}
                      {source.provenance === "expert_reviewed"
                        ? `Expert-reviewed by ${source.reviewer}` : "Source-backed, not expert-reviewed"}
                    </p>
                    {source.sourceTitle && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {source.sourcePublisher ? `${source.sourcePublisher} — ` : ""}{source.sourceTitle}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

type Message = {
  id: number;
  conversationId: number;
  role: string;
  content: string;
  language: string;
  status: string;
  createdAt: Date;
  images: Image[];
};

type Assessment = {
  observedSigns: string[];
  possibleCauses: string[];
  followUpQuestions: string[];
  immediateActions: string[];
  whenToSeekHelp: string;
  uncertainty: { level: string; reason: string };
  citations?: Array<{ problem: string }>;
};

export default async function AdminReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ conversationId: string }>;
  searchParams: Promise<{ answer?: string }>;
}) {
  const { conversationId } = await params;
  const { answer } = await searchParams;

  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session) redirect("/login");
  if (!isTeam(session.user.role)) redirect("/chat");
  if (!session.user.twoFactorEnabled) redirect("/two-step");

  const conversation = await getAdminConversation(conversationId);

  if (!conversation) {
    redirect("/admin/dashboard");
  }

  const messages: Message[] = (conversation.messages ?? []).map((m) => ({
    ...m,
    role: m.role as "user" | "assistant",
  }));

  // Show the assessment the admin actually clicked in the review queue, and
  // fall back to the most recent one for a direct link.
  const assessmentRecords = conversation.assessments ?? [];
  const assessmentRecord =
    assessmentRecords.find((record) => record.question === answer) ??
    assessmentRecords[assessmentRecords.length - 1] ??
    null;

  // The crop may change during a chat. Show the one this answer was about.
  const crop = conversation.messages.find((message) => message.id === assessmentRecord?.messageId)?.crop
    ?? conversation.crop;

  // Human review history for the flagged assessment. Reviews are append-only,
  // so the latest decision is shown first.
  const safetyReviews = assessmentRecord
    ? await getSafetyReviews(assessmentRecord.id)
    : [];
  const latest = safetyReviews[0];
  const withdrawal = assessmentRecord?.withdrawn
    ? safetyReviews.find((review) => review.decision === "unsafe") : undefined;
  // The AI sees earlier messages, so answers given before the withdrawal may
  // repeat it. The extra minutes cover one already being written at the time.
  const later = withdrawal ? assessmentRecords.filter((record) => record.id > assessmentRecord.id
    && record.createdAt.getTime() < withdrawal.createdAt.getTime() + 5 * 60_000 && !record.withdrawn && record.details?.earlierMessages !== 0) : [];

  let parsedAssessment: Assessment | null = null;
  if (assessmentRecord) {
    try {
      parsedAssessment = JSON.parse(
        assessmentRecord.structuredResult
      ) as Assessment;
    } catch {
      parsedAssessment = null;
    }
  }

  return (
    <AdminShell
      title={`Conversation ${chatReference(conversation.publicId)}`}
      subtitle="Check the assessment against the farmer’s messages and record your decision."
    >
      <div className="mb-4 flex items-center gap-2">
        <Link
          href="/admin/dashboard"
          className={cn(
            buttonVariants({ variant: "outline", size: "sm" }),
            "inline-flex min-h-11 items-center gap-2 rounded-xl"
          )}
        >
          <ArrowLeft className="size-4" /> Back to dashboard
        </Link>
      </div>

      <Card className="mb-6 rounded-3xl shadow-sm sm:[--card-spacing:1.5rem]">
        <CardHeader>
          <CardTitle className="line-clamp-2 text-xl font-semibold tracking-tight">
            {messages[0]?.content?.trim().startsWith(conversation.title) ? messages[0].content : conversation.title || "Untitled conversation"}
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            {crop === UNSPECIFIED_CROP ? "Crop unspecified" : <span className="capitalize">{crop}</span>} · Updated{" "}
            {formatTime.format(new Date(conversation.updatedAt))} WAT
          </p>
        </CardHeader>
        <CardContent>
          {conversation.outside && <p className="mb-2 text-sm">You can see the answer assigned to you and the messages before it. Later messages and contact details are hidden.</p>}
          <p className="text-sm text-muted-foreground">
            {messages.length} {messages.length === 1 ? "message" : "messages"} in this conversation.
          </p>
        </CardContent>
      </Card>

      {parsedAssessment && (
        <Card className="mb-6 rounded-3xl shadow-sm sm:[--card-spacing:1.5rem]">
          <CardHeader>
            <CardTitle className="text-xl font-semibold tracking-tight">Crop assessment</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-5 leading-relaxed sm:grid-cols-2">
            {parsedAssessment.observedSigns.length > 0 && (
              <div>
                <p className="text-sm font-semibold text-primary mb-1">
                  Observed signs
                </p>
                <ul className="text-sm text-muted-foreground space-y-1 list-disc pl-4">
                  {parsedAssessment.observedSigns.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </div>
            )}
            {parsedAssessment.possibleCauses.length > 0 && (
              <div>
                <p className="text-sm font-semibold text-primary mb-1">
                  Possible causes
                </p>
                <ul className="text-sm text-muted-foreground space-y-1 list-disc pl-4">
                  {parsedAssessment.possibleCauses.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </div>
            )}
            {parsedAssessment.followUpQuestions?.length > 0 && (
              <div>
                <p className="mb-1 font-semibold text-primary">Things to check</p>
                <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
                  {parsedAssessment.followUpQuestions.map((question, index) => <li key={index}>{question}</li>)}
                </ul>
              </div>
            )}
            {parsedAssessment.immediateActions.length > 0 && (
              <div>
                <p className="text-sm font-semibold text-primary mb-1">
                  Suggested actions
                </p>
                <ul className="text-sm text-muted-foreground space-y-1 list-disc pl-4">
                  {parsedAssessment.immediateActions.map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                </ul>
              </div>
            )}
            {parsedAssessment.whenToSeekHelp && (
              <p className="text-sm text-muted-foreground">
                <span className="font-semibold">When to seek help:</span>{" "}
                {parsedAssessment.whenToSeekHelp}
              </p>
            )}
            {parsedAssessment.uncertainty && (
              <p className="text-sm text-muted-foreground">
                <span className="font-semibold">Uncertainty:</span>{" "}
                {parsedAssessment.uncertainty.level} —{" "}
                {parsedAssessment.uncertainty.reason}
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {assessmentRecord && <AnswerRecord record={assessmentRecord} citations={parsedAssessment?.citations?.map(({ problem }) => problem) ?? []} />}

      {assessmentRecord?.case && (
        <Card className="mb-6 rounded-3xl shadow-sm sm:[--card-spacing:1.5rem]">
          <CardHeader>
            <CardTitle className="text-xl font-semibold tracking-tight">Case</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5 text-sm">
            <dl className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
              <div>
                <dt className="font-semibold text-primary">Priority</dt>
                <dd className="text-muted-foreground">{PRIORITIES[assessmentRecord.case.priority]}</dd>
              </div>
              <div>
                <dt className="font-semibold text-primary">Why it is here</dt>
                <dd className="text-muted-foreground">{assessmentRecord.case.reasons.map((reason) => REASONS[reason].label).join(", ")}</dd>
              </div>
              {assessmentRecord.case.due_in !== null && (
                <>
                  <div>
                    <dt className="font-semibold text-primary">Waiting</dt>
                    <dd className="text-muted-foreground">{duration(assessmentRecord.case.waiting ?? 0)}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-primary">Due</dt>
                    <dd className={assessmentRecord.case.overdue ? "font-semibold text-destructive" : "text-muted-foreground"}>
                      {dueText(assessmentRecord.case.due_in)}
                    </dd>
                  </div>
                </>
              )}
              {/* Shown apart from the form, so a competing change is visible. */}
              {!conversation.outside && <div>
                <dt className="font-semibold text-primary">Assigned to</dt>
                <dd className="text-muted-foreground">
                  {assessmentRecord.case.assignee_name ?? "Nobody yet"}
                  {assessmentRecord.case.backup_name && `, with ${assessmentRecord.case.backup_name} as backup`}
                </dd>
              </div>}
            </dl>
            {!conversation.outside && <AssignReview
              assessmentId={assessmentRecord.id} staff={conversation.staff} me={session.user.id}
              assignee={assessmentRecord.case.assignee} backup={assessmentRecord.case.backup} />}
          </CardContent>
        </Card>
      )}

      {assessmentRecord && assessmentRecord.reports.length > 0 && (
        <Card className="mb-6 rounded-3xl border-l-4 border-l-amber-500 shadow-sm sm:[--card-spacing:1.5rem]">
          <CardHeader>
            <CardTitle className="text-xl font-semibold tracking-tight">Concerns from the farmer</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2">
              {assessmentRecord.reports.map((report) => (
                <li key={report.id} className="rounded-lg border border-border/70 p-3 text-sm wrap-anywhere">
                  <p className="font-semibold">
                    {reportLabel(report)}{report.id > (safetyReviews[0]?.seenReportId ?? 0) && " · New"}
                  </p>
                  {/* Words sent with feedback are in the feedback card. */}
                  {report.source === "report" && report.details && <p className="whitespace-pre-wrap text-muted-foreground">{report.details}</p>}
                  <p className="mt-1 text-xs text-muted-foreground">{formatTime.format(new Date(report.createdAt))} WAT</p>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {assessmentRecord?.check && (
        <Card className="mb-6 rounded-3xl shadow-sm sm:[--card-spacing:1.5rem]">
          <CardHeader>
            <CardTitle className="text-xl font-semibold tracking-tight">How the crop did</CardTitle>
            <p className="text-sm text-muted-foreground">The farmer said this on {formatTime.format(new Date(assessmentRecord.check.createdAt))} WAT. It does not show that the advice caused the change.</p>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-3 text-sm sm:grid-cols-3">
              {([["action", "What they did"], ["change", "The crop now"], ["visit", "An adviser visited"]] as const).map(([part, label]) => (
                <div key={part}><dt className="text-muted-foreground">{label}</dt><dd className="font-semibold">{checkLabel(part, assessmentRecord.check![part])}</dd></div>
              ))}
            </dl>
            {assessmentRecord.check.note && <p className="mt-3 text-sm whitespace-pre-wrap wrap-anywhere text-muted-foreground">{assessmentRecord.check.note}</p>}
          </CardContent>
        </Card>
      )}

      {assessmentRecord && assessmentRecord.feedback.length > 0 && (
        <Card className="mb-6 rounded-3xl shadow-sm sm:[--card-spacing:1.5rem]">
          <CardHeader>
            <CardTitle className="text-xl font-semibold tracking-tight">Feedback from the farmer</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2">
              {assessmentRecord.feedback.map((item) => (
                <li key={item.id} className="rounded-lg border border-border/70 p-3 text-sm wrap-anywhere">
                  <p className="font-semibold">{outcomeLabel(item.helpful)}</p>
                  {item.farmerObservation && <p className="whitespace-pre-wrap text-muted-foreground">{item.farmerObservation}</p>}
                  <p className="mt-1 text-xs text-muted-foreground">{formatTime.format(new Date(item.createdAt))} WAT</p>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {assessmentRecord && (
        <Card className="mb-6 rounded-3xl shadow-sm sm:[--card-spacing:1.5rem]">
          <CardHeader>
            <CardTitle className="text-xl font-semibold tracking-tight">Human safety review</CardTitle>
            <p className="text-sm text-muted-foreground">
              Marking advice unsafe withdraws it from the farmer’s chat. Restoring it takes two people: one asks and another approves. Each decision is recorded.
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            {assessmentRecord.withdrawn && (
              <p className="rounded-lg bg-destructive/10 p-3 text-sm font-medium text-destructive">
                Withdrawn. The farmer sees {withdrawal?.correction ? "the correction below" : "a notice"} instead of this advice.
              </p>
            )}
            {later.length > 0 && (
              <div className="rounded-lg bg-amber-100 p-3 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">
                <p>The farmer can still see later answers in this chat, and they may repeat this advice. Check each one.</p>
                <ul className="mt-1">
                  {later.map((record) => (
                    <li key={record.id}>
                      <Link className="inline-flex min-h-11 items-center font-semibold underline"
                        href={`/admin/review/${conversation.publicId}?answer=${record.question}`}>
                        Answer from {formatTime.format(new Date(record.createdAt))} WAT
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {safetyReviews.length > 0 && (
              <ul className="space-y-2">
                {safetyReviews.map((review) => (
                  <li
                    key={review.id}
                    className="rounded-lg border border-border/70 p-3 text-sm wrap-anywhere"
                  >
                    <p className="font-semibold">{reviewDecisionLabel(review.decision)}</p>
                    <p className="whitespace-pre-wrap text-muted-foreground">{review.notes}</p>
                    {review.correction && (
                      <div className="mt-2 rounded-lg bg-primary/5 p-3">
                        <p className="font-semibold">Correction for the farmer</p>
                        <p className="whitespace-pre-wrap">{review.correction}</p>
                      </div>
                    )}
                    <p className="mt-1 text-xs text-muted-foreground">
                      {review.reviewer ?? "Former staff member"} · {formatTime.format(new Date(review.createdAt))} WAT
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {/* Each answer gets its own form, so a draft never moves to another one. */}
            <SafetyReviewForm
              key={assessmentRecord.id} assessmentId={assessmentRecord.id}
              seenReviewId={latest?.id ?? 0} seenReportId={assessmentRecord.reports.at(-1)?.id ?? 0}
              withdrawn={assessmentRecord.withdrawn} correction={withdrawal?.correction ?? ""}
              restore={latest?.decision !== "reinstate_requested" ? null : latest.adminId === session.user.id ? "mine" : "other"}
              language={messages.find((message) => message.id === assessmentRecord.assistantMessageId)?.language ?? null} />
          </CardContent>
        </Card>
      )}

      {assessmentRecord?.case && !conversation.outside && (
        <Card className="mb-6 rounded-3xl shadow-sm sm:[--card-spacing:1.5rem]">
          <CardHeader>
            <CardTitle className="text-xl font-semibold tracking-tight">Follow-up</CardTitle>
            <p className="text-sm text-muted-foreground">
              Withdrawn advice stays in the queue until this case is closed. Contact the farmer only if they agreed.
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            <dl className="grid gap-x-5 gap-y-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="font-semibold text-primary">Agreed to contact</dt>
                <dd className="text-muted-foreground wrap-anywhere">
                  {!assessmentRecord.permission ? "Not given"
                    : assessmentRecord.permission.contact
                      ? `${assessmentRecord.permission.method === "whatsapp" ? "WhatsApp" : "Phone call"}: ${assessmentRecord.permission.contact}`
                      : `Ended ${formatTime.format(assessmentRecord.permission.endedAt!)} WAT. The number was deleted.`}
                </dd>
              </div>
              {withdrawal && (
                <div>
                  <dt className="font-semibold text-primary">Withdrawal notice</dt>
                  <dd className="text-muted-foreground">
                    {withdrawal.acknowledgedAt ? `Farmer confirmed reading it ${formatTime.format(withdrawal.acknowledgedAt)} WAT`
                      : withdrawal.shownAt ? `Chat opened ${formatTime.format(withdrawal.shownAt)} WAT, not confirmed`
                      : "Not opened in the chat yet"}
                  </dd>
                </div>
              )}
            </dl>
            {assessmentRecord.updates.length > 0 && (
              <ul className="space-y-2">
                {assessmentRecord.updates.map((update) => (
                  <li key={update.id} className="rounded-lg border border-border/70 p-3 text-sm wrap-anywhere">
                    <p className="font-semibold">
                      {update.nextCheck ? contactLabel(update.contact) : `Closed · ${contactLabel(update.contact)}`}
                    </p>
                    <p className="text-muted-foreground">
                      Visit: {visitLabel(update.visit).toLowerCase()}
                      {update.nextCheck && ` · Next check ${formatDay.format(new Date(update.nextCheck))}`}
                    </p>
                    <p className="whitespace-pre-wrap text-muted-foreground">{update.note}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {update.author ?? "Former staff member"} · {formatTime.format(update.createdAt)} WAT
                    </p>
                  </li>
                ))}
              </ul>
            )}
            <CaseUpdateForm
              key={assessmentRecord.id} assessmentId={assessmentRecord.id}
              seenUpdateId={assessmentRecord.updates[0]?.id ?? 0} seenReviewId={latest?.id ?? 0}
              permission={Boolean(assessmentRecord.permission?.contact)}
              visit={(assessmentRecord.updates[0]?.nextCheck ? assessmentRecord.updates[0].visit : "undecided") as CaseUpdateInput["visit"]}
              today={localDay(0)} latest={localDay(MAX_CHECK_DAYS)} />
          </CardContent>
        </Card>
      )}

      <Card className="rounded-3xl shadow-sm sm:[--card-spacing:1.5rem]">
        <CardHeader>
          <CardTitle className="text-xl font-semibold tracking-tight">Messages</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="space-y-4 px-4 sm:px-6">
            {messages.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">
                No messages yet.
              </p>
            ) : (
              messages.map((message) => (
                <article
                  key={message.id}
                  className={cn(
                    "flex",
                    message.role === "user" ? "justify-end" : "justify-start"
                  )}
                >
                  <div
                    className={cn(
                      "max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-6",
                      message.role === "user"
                        ? "rounded-tr-sm bg-primary text-primary-foreground"
                        : "rounded-tl-sm bg-muted text-muted-foreground"
                    )}
                  >
                    {message.images.length > 0 && (
                      <div className="mb-3 flex flex-wrap gap-2">
                        {message.images.map((img) => (
                          <Image
                            key={img.id}
                            src={`/api/photos/${img.id}`}
                            unoptimized
                            alt="Crop photo attached to message"
                            width={128}
                            height={96}
                            className="h-24 w-32 rounded-lg object-cover"
                          />
                        ))}
                      </div>
                    )}
                    {message.role === "user" ? <p className="whitespace-pre-wrap">{message.content}</p> : <ReplyText text={message.content} />}
                    <p className="mt-1 text-xs opacity-90">
                      {message.role === "user" ? "Farmer" : "Vunata"} &nbsp;·&nbsp;{" "}
                      {formatTime.format(new Date(message.createdAt))} WAT &nbsp;·&nbsp;
                      {message.language}
                    </p>
                  </div>
                </article>
              ))
            )}
          </div>
        </CardContent>
      </Card>

      <div className="mt-6">
        {conversation.guest && session.user.role === "admin" && <DeleteGuestChat id={conversation.publicId} />}
      </div>
      <div className="flex justify-end">
        <Link
          href="/admin/dashboard"
          className={cn(buttonVariants({ variant: "outline" }), "inline-flex min-h-11 items-center gap-2 rounded-xl")}
        >
          <ArrowLeft className="size-4" /> Back to dashboard
        </Link>
      </div>
    </AdminShell>
  );
}
