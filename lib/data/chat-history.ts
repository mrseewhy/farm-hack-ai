import { sql } from "drizzle-orm";
import { isPublicId } from "@/lib/public-id";
import { withdrawn } from "@/lib/review-policy";
import { db } from "./dal/db";

export const HISTORY_PAGE = 30;
export type HistoryPage = { chats: { id: string; title: string }[]; next: string | null };

/** "time|public id" of the last chat shown. The time is database text, because a browser date loses digits. */
const CURSOR = /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d{1,6})?)\|([0-9a-f-]{36})$/;

/** One page of a farmer's chats, newest first. Null when the cursor is not one of ours. Internal only. */
export async function chatHistory(userId: string, before: string | null = null): Promise<HistoryPage | null> {
  const cursor = before === null ? null : CURSOR.exec(before);
  if (before !== null && (!cursor || !isPublicId(cursor[2]))) return null;
  const { rows } = await db.execute<{ id: string; title: string; at: string }>(sql`
    select public_id as id, title, updated_at::text as at from conversations where user_id = ${userId}
      ${cursor ? sql`and (updated_at, public_id) < (${cursor[1]}::timestamp, ${cursor[2]}::uuid)` : sql``}
    order by updated_at desc, public_id desc limit ${HISTORY_PAGE + 1}`);
  const page = rows.slice(0, HISTORY_PAGE);
  const last = page.at(-1);
  return {
    chats: page.map(({ id, title }) => ({ id, title })),
    next: rows.length > HISTORY_PAGE && last ? `${last.at}|${last.id}` : null,
  };
}

/**
 * A short code that changes when anything the farmer would see in this chat
 * changes: messages, answers, photos, withdrawals, corrections, retries and
 * pauses. An open page asks for this instead of the whole chat. Null when the
 * chat is not theirs. Internal only.
 */
export async function chatVersion(owner: string, id: number): Promise<string | null> {
  const { rows: [row] } = await db.execute<{ version: string }>(sql`
    select md5(row(
      (select array_agg(row(m.id, m.awaiting_photo, m.awaiting_photo and m.created_at > now() - interval '2 minutes',
          coalesce(u.lease_until >= now(), false), j.status, j.attempts, j.available_at,
          -- The time shown for the next try moves on each hour.
          case when j.status = 'queued' then date_trunc('hour', now()) end,
          (select count(*) from message_images i where i.message_id = m.id))::text order by m.id)
        from messages m left join assessment_usage u on u.message_id = m.id left join assessment_jobs j on j.message_id = m.id
        where m.conversation_id = c.id),
      (select array_agg(row(a.id, a.assistant_message_id,
          (select array_agg(row(r.id, r.acknowledged_at is not null)::text order by r.id) from safety_reviews r where r.assessment_id = a.id),
          (select count(*) from answer_reports p where p.assessment_id = a.id),
          (select row(p.contact is not null, p.agreed_at)::text from contact_permissions p where p.assessment_id = a.id))::text order by a.id)
        from assessments a where a.conversation_id = c.id),
      (select count(*) from follow_ups f where f.conversation_id = c.id),
      (select count(*) from crop_checks k join assessments a on a.id = k.assessment_id where a.conversation_id = c.id),
      (select max(p.id) from answer_pauses p where p.resumed_at is null)
    )::text) as version from conversations c where c.id = ${id} and c.user_id = ${owner}`);
  return row?.version ?? null;
}

/** The newest chat whose last answer is old enough to ask how the crop did, with no reply yet. Internal only. */
export async function followUpReminder(userId: string, cutoff: Date) {
  const { rows: [row] } = await db.execute<{ conversationId: string; messageId: string }>(sql`
    select c.public_id as "conversationId",
      (select m.public_id from messages m where m.id = assessments.assistant_message_id) as "messageId"
    from assessments join conversations c on c.id = assessments.conversation_id
    where c.user_id = ${userId} and assessments.assistant_message_id is not null and not ${withdrawn}
      and assessments.id = (select max(n.id) from assessments n where n.conversation_id = c.id)
      and not exists (select 1 from crop_checks k where k.assessment_id = assessments.id)
      and assessments.created_at < ${cutoff.toISOString()}::timestamptz at time zone 'UTC'
    order by assessments.created_at desc limit 1`);
  return row ?? null;
}
