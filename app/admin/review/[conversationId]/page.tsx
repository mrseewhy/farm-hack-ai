import { isStaff } from "@/lib/roles";
import { UNSPECIFIED_CROP } from "@/lib/crops";
import { reviewDecisionLabel } from "@/lib/review-policy";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import Image from "next/image";
import { auth } from "@/lib/auth";
import Link from "next/link";
import {
  getAdminConversation,
  getSafetyReviews,
} from "@/lib/data/actions/admin";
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

function ReplyText({ text }: { text: string }) {
  // Only interpret bold labels emitted by our formatter. Everything else stays plain text.
  return <div className="whitespace-pre-wrap">
    {text.split(/(\*\*[^*\n]+\*\*)/g).map((part, i) => i % 2
      ? <strong className="font-semibold text-foreground" key={i}>{part.slice(2, -2)}</strong>
      : part)}
  </div>;
}

type Image = {
  id: number;
  cloudinaryPublicId: string;
  secureUrl: string;
};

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
};

export default async function AdminReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ conversationId: string }>;
  searchParams: Promise<{ assessmentId?: string }>;
}) {
  const { conversationId } = await params;
  const { assessmentId } = await searchParams;
  const id = Number(conversationId);

  if (!id) {
    redirect("/admin/dashboard");
  }

  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session) redirect("/login");
  if (!isStaff(session.user.role)) redirect("/chat");

  const conversation = await getAdminConversation(id);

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
    assessmentRecords.find((record) => String(record.id) === assessmentId) ??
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
      title={`Conversation #${conversation.id}`}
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

      {assessmentRecord && (
        <Card className="mb-6 rounded-3xl shadow-sm sm:[--card-spacing:1.5rem]">
          <CardHeader>
            <CardTitle className="text-xl font-semibold tracking-tight">Human safety review</CardTitle>
            <p className="text-sm text-muted-foreground">
              Marking advice unsafe withdraws it from the farmer’s chat. Only a later approval restores it. Each decision is recorded.
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            {safetyReviews.length > 0 && (
              <ul className="space-y-2">
                {safetyReviews.map((review) => (
                  <li
                    key={review.id}
                    className="rounded-lg border border-border/70 p-3 text-sm"
                  >
                    <p className="font-semibold">{reviewDecisionLabel(review.decision)}</p>
                    <p className="text-muted-foreground">{review.notes}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {formatTime.format(new Date(review.createdAt))} WAT
                    </p>
                  </li>
                ))}
              </ul>
            )}
            <SafetyReviewForm assessmentId={assessmentRecord.id} />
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
                            src={img.secureUrl}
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

      <div className="mt-6 flex justify-end">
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
