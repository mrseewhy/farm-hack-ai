import { sql } from "drizzle-orm";
import { safetyText } from "@/lib/safety";

export function reviewDecisionLabel(decision: string) {
  switch (decision) {
    case "needs_follow_up": return "Needs follow-up";
    case "approved": return "Approved";
    case "unsafe": return "Unsafe";
    default: return decision;
  }
}

export function reportLabel({ source, reason }: { source: string; reason: string | null }) {
  if (source === "feedback") return "Said the advice did not help";
  switch (reason) {
    case "harmful": return "It could be harmful";
    case "wrong": return "It looks wrong";
    case "unclear": return "Hard to understand";
    default: return "No reason given";
  }
}

// A follow-up note cannot release an unsafe answer. Only a later approval can.
export const withdrawn = sql<boolean>`coalesce((
  select r.decision = 'unsafe' from safety_reviews r
  where r.assessment_id = assessments.id
    and r.decision in ('unsafe', 'approved')
  order by r.id desc limit 1
), false)`;

// Any later decision ends an approval, so the farmer never sees a stale one.
export const approved = sql<boolean>`coalesce((
  select r.decision = 'approved' from safety_reviews r
  where r.assessment_id = assessments.id
  order by r.id desc limit 1
), false)`;

// Staff see every uncertain answer and every answer a grower was unhappy with.
export const needsStaff = sql<boolean>`(
  (assessments.structured_result)::jsonb -> 'uncertainty' ->> 'level' in ('medium','high')
  or exists (select 1 from answer_reports p where p.assessment_id = assessments.id)
)`;

// Approved or unsafe closes a case, until a report arrives that staff had not
// seen. Reopening a case never restores withdrawn advice.
export const pendingReview = sql<boolean>`(${needsStaff} and (
  coalesce((select r.decision from safety_reviews r
    where r.assessment_id = assessments.id order by r.id desc limit 1),
    'pending') in ('pending', 'needs_follow_up')
  or exists (select 1 from answer_reports p where p.assessment_id = assessments.id
    and p.id > coalesce((select r.seen_report_id from safety_reviews r
      where r.assessment_id = assessments.id order by r.id desc limit 1), 0))
))`;

// Legacy assessments may have no reply link. In that case hide all unlinked
// assistant text in that conversation rather than guessing from adjacency.
export const hiddenReply = sql<boolean>`(messages.role = 'assistant' and exists (
  select 1 from assessments where assessments.conversation_id = messages.conversation_id
    and (assessments.assistant_message_id = messages.id or
      (assessments.assistant_message_id is null and not exists (
        select 1 from assessments linked where linked.assistant_message_id = messages.id
      )))
    and ${withdrawn}
))`;

export function redactReply<
  T extends { withdrawn: boolean; language: string; content: string },
>(message: T) {
  return message.withdrawn
    ? { ...message, content: safetyText(message.language).withheld }
    : message;
}
