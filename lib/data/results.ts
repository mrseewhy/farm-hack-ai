import { sql } from "drizzle-orm";
import type { CostKind } from "@/lib/results";
import { followUpReminderHours } from "@/lib/reminders";
import { db } from "./dal/db";
import { reviewCases } from "./review-cases";

/** One row for each channel and language, and the same totals for everyone. */
export type Access = {
  channel: string; language: string; questions: number; answered: number;
  first: number; firstAnswered: number; firstAccepted: number; firstHelped: number;
  claimed: number; week: number; weekDue: number; month: number; monthDue: number;
};

/**
 * Totals for the last `days` days. Counts only, and no person, chat or word of
 * what anyone wrote.
 *
 * A question is counted once, however often it was tried. "Answered" means the AI
 * gave advice, so a standard "please see an officer" message is not counted.
 */
export async function getResults(days: number) {
  const since = sql`(now() - make_interval(days => ${days}::int))`;
  // created_at columns without a time zone are in UTC.
  const old = sql`(now() at time zone 'UTC' - make_interval(days => ${days}::int))`;
  const [access, service, followUp, costs, model, whatsapp] = await Promise.all([
    db.execute<Access & { everyone: boolean }>(sql`
      with asked as (
        select q.*, exists (select 1 from ai_events e where e.case_id = q.id and e.outcome in ('ok', 'filtered')) as advised,
          coalesce((select r.decision = 'approved' from assessments a join safety_reviews r on r.assessment_id = a.id
            where a.message_id = q.message_id order by r.id desc limit 1), false) as accepted,
          q.channel = 'guest' and exists (select 1 from messages m join conversations c on c.id = m.conversation_id
            where m.id = q.message_id and c.user_id not like 'guest:%') as claimed
        from question_metrics q where q.asked_at > ${since})
      select grouping(channel) = 1 as everyone, channel, language, count(*)::int as questions, count(*) filter (where advised)::int as answered,
        count(*) filter (where first)::int as first, count(*) filter (where first and advised)::int as "firstAnswered",
        count(*) filter (where first and advised and accepted)::int as "firstAccepted",
        count(*) filter (where first and advised and helpful = 'yes')::int as "firstHelped",
        count(*) filter (where claimed)::int as claimed,
        count(*) filter (where first and asked_at < now() - interval '7 days' and next_at < asked_at + interval '7 days')::int as week,
        count(*) filter (where first and asked_at < now() - interval '7 days')::int as "weekDue",
        count(*) filter (where first and asked_at < now() - interval '30 days' and returned_at < asked_at + interval '30 days')::int as month,
        count(*) filter (where first and asked_at < now() - interval '30 days')::int as "monthDue"
      from asked group by grouping sets ((channel, language), ()) order by everyone desc, questions desc, channel, language`),
    db.execute<{ answers: number; reports: number; serious: number; withdrawn: number; fix: number | null; open: number; overdue: number; closed: number; used: number; network: number; full: number; since: string | null }>(sql`
      select (select count(*)::int from assessments where created_at > ${old}) as answers,
        (select count(*)::int from answer_reports where created_at > ${old}) as reports,
        (select count(distinct assessment_id)::int from answer_reports where created_at > ${old} and reason in ('harmful', 'worse')) as serious,
        (select count(distinct assessment_id)::int from safety_reviews where created_at > ${old} and decision = 'unsafe') as withdrawn,
        -- From the first sign of trouble to the first withdrawal of that answer.
        (select percentile_cont(0.5) within group (order by extract(epoch from t.at - coalesce((select min(p.created_at) from answer_reports p
            where p.assessment_id = a.id and p.created_at <= t.at), a.created_at)) / 3600)::float
          from (select assessment_id, min(created_at) as at from safety_reviews where decision = 'unsafe' group by assessment_id) t
          join assessments a on a.id = t.assessment_id where t.at > ${old}) as fix,
        c.open, c.overdue, c.closed, g.used, g.network, g.full, (select min(asked_at)::text from question_metrics) as since
      from (select count(*) filter (where c.pending)::int as open, count(*) filter (where c.pending and c.overdue)::int as overdue,
          count(*) filter (where not c.pending and c.handled_at > ${old})::int as closed from ${reviewCases} c) c,
        (select coalesce(sum(count) filter (where reason = 'used'), 0)::int as used, coalesce(sum(count) filter (where reason = 'network'), 0)::int as network,
          coalesce(sum(count) filter (where reason = 'full'), 0)::int as full from guest_refusals
          where day > (now() at time zone 'Africa/Lagos')::date - ${days}::int) g`),
    db.execute<{ due: number; replied: number; better: number; same: number; worse: number; unknown: number; none: number; visited: number }>(sql`
      select count(*)::int as due, count(k.assessment_id)::int as replied,
        count(*) filter (where k.change = 'better')::int as better, count(*) filter (where k.change = 'same')::int as same,
        count(*) filter (where k.change = 'worse')::int as worse, count(*) filter (where k.change = 'unknown')::int as unknown,
        count(*) filter (where k.action = 'none')::int as none, count(*) filter (where k.visit = 'yes')::int as visited
      from assessments a join conversations c on c.id = a.conversation_id left join crop_checks k on k.assessment_id = a.id
      where a.created_at > ${old} and a.created_at <= now() at time zone 'UTC' - make_interval(hours => ${followUpReminderHours()}::int)
        and c.user_id not like 'guest:%' and a.assistant_message_id is not null
        and a.id = (select max(n.id) from assessments n where n.conversation_id = a.conversation_id)`),
    db.execute<{ kind: CostKind; naira: number; minutes: number }>(sql`
      select kind, sum(naira)::float as naira, coalesce(sum(minutes), 0)::int as minutes from service_costs
      where day > (now() at time zone 'Africa/Lagos')::date - ${days}::int group by kind`),
    db.execute<{ dollars: number; attempts: number; questions: number; unreported: number; resolved: number }>(sql`
      select coalesce(sum(e.estimated_cost_micro_usd), 0)::float / 1000000 as dollars, count(*)::int as attempts,
        count(distinct e.case_id)::int as questions, coalesce(sum(e.unreported_calls), 0)::int as unreported,
        -- Advice was given and nothing about it is waiting for staff.
        (select count(*)::int from question_metrics q join assessments a on a.message_id = q.message_id
          where q.asked_at > ${since} and exists (select 1 from ai_events d where d.case_id = q.id and d.outcome in ('ok', 'filtered'))
            and not exists (select 1 from ${reviewCases} c where c.pending and c.id = a.id)) as resolved
      from ai_events e where e.case_id is not null and e.created_at > ${old}`),
    db.execute<{ taps: number; logged: number; completed: number; referred: number; web: number; silent: number; stopped: number; linked: number; minutes: number | null }>(sql`
      select (select coalesce(sum(count), 0)::int from link_taps where link = 'whatsapp' and day > (now() at time zone 'Africa/Lagos')::date - ${days}::int) as taps,
        count(*)::int as logged, count(*) filter (where result in ('answered', 'referred'))::int as completed,
        count(*) filter (where result = 'referred')::int as referred, count(*) filter (where result = 'web')::int as web,
        count(*) filter (where result = 'silent')::int as silent, count(*) filter (where result = 'stopped')::int as stopped,
        count(conversation_id)::int as linked, percentile_cont(0.5) within group (order by minutes)::float as minutes
      from staffed_answers where day > (now() at time zone 'Africa/Lagos')::date - ${days}::int`),
  ]);
  const nobody: Access = { channel: "", language: "", questions: 0, answered: 0, first: 0, firstAnswered: 0, firstAccepted: 0, firstHelped: 0, claimed: 0, week: 0, weekDue: 0, month: 0, monthDue: 0 };
  return {
    everyone: access.rows.find((row) => row.everyone) ?? nobody,
    groups: access.rows.filter((row) => !row.everyone),
    service: service.rows[0], followUp: followUp.rows[0], costs: costs.rows, model: model.rows[0], whatsapp: whatsapp.rows[0],
  };
}
export type Results = Awaited<ReturnType<typeof getResults>>;
