import { sql, type SQL } from "drizzle-orm";
import { safetyText } from "@/lib/safety";

export function reviewDecisionLabel(decision: string) {
  switch (decision) {
    case "needs_follow_up": return "Needs follow-up";
    case "approved": return "Approved";
    case "unsafe": return "Unsafe";
    case "reinstate_requested": return "Restore requested";
    default: return decision;
  }
}

export function outcomeLabel(helpful: string) {
  return helpful === "yes" ? "The advice helped" : helpful === "no" ? "The advice did not help" : "Not sure yet";
}

export function contactLabel(contact: string) {
  return contact === "reached" ? "Reached the farmer" : contact === "failed" ? "Could not reach the farmer" : "No contact";
}

export function visitLabel(visit: string) {
  switch (visit) {
    case "not_needed": return "Not needed";
    case "planned": return "Planned";
    case "done": return "Done";
    default: return "Not decided";
  }
}

export function reportLabel({ source, reason }: { source: string; reason: string | null }) {
  if (source === "feedback") return "Said the advice did not help";
  if (source === "check") return "Later said the crop got worse";
  switch (reason) {
    case "harmful": return "It could be harmful";
    case "worse": return "The crop got worse";
    case "wrong": return "It looks wrong";
    case "unclear": return "Hard to understand";
    default: return "No reason given";
  }
}

// A follow-up note or a request to restore cannot release an unsafe answer. Only
// a later approval can, and lib/data/safety-reviews.ts requires a second person.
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

// What the farmer sees instead of withdrawn advice, if staff wrote anything. The
// latest withdrawal decides, and an approval ends it. Staff notes never leave here.
export const correction = sql<string | null>`(
  select r.correction from assessments a join safety_reviews r on r.assessment_id = a.id
  where a.assistant_message_id = messages.id and r.decision in ('unsafe', 'approved')
  order by r.id desc limit 1
)`;

// The withdrawal the farmer is looking at, so that confirming it is exact.
const notice = (value: "id" | "public_id" | "acknowledged_at is not null") => sql`(
  select case when r.decision = 'unsafe' then r.${sql.raw(value)} end
  from assessments a join safety_reviews r on r.assessment_id = a.id
  where a.assistant_message_id = messages.id and r.decision in ('unsafe', 'approved')
  order by r.id desc limit 1
)`;
export const noticeId = notice("id") as SQL<number | null>;
export const noticePublicId = notice("public_id") as SQL<string | null>;
export const noticeRead = notice("acknowledged_at is not null") as SQL<boolean | null>;

// The chat shows only the last digits, enough to recognise the number.
export const permission = sql<{ method: "call" | "whatsapp"; ending: string } | null>`(
  select json_build_object('method', p.method, 'ending', right(p.contact, 4))
  from assessments a join contact_permissions p on p.assessment_id = a.id
  where a.assistant_message_id = messages.id and p.contact is not null
)`;

export function redactReply<
  T extends { withdrawn: boolean; language: string; content: string },
>(message: T) {
  return message.withdrawn
    ? { ...message, content: safetyText(message.language).withheld }
    : message;
}
