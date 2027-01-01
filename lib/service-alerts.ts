import { sql } from "drizzle-orm";
import { NO_CHANNEL, deliverAlerts } from "@/lib/alert-delivery";
import { buildAlertWebhookPayload, evaluateAlerts, type OperationalAlert } from "@/lib/alerts";
import { db } from "@/lib/data/dal/db";
import { getOperationalSnapshot } from "@/lib/health";

/** An urgent alert nobody has taken goes to the backup after this. */
export const ESCALATE_HOURS = 2;

type Row = OperationalAlert & { id: number };
const columns = sql`id, alert_key as key, severity, metric, value, threshold, message`;

/** The email of each person on duty, if they still have working staff access. */
async function onDuty() {
  const { rows } = await db.execute<{ duty: "operator" | "backup"; email: string }>(sql`
    select o.duty, u.email from service_operators o join "user" u on u.id = o.user_id
    where u.role in ('manager', 'admin') and not u.banned`);
  const email = (duty: string) => rows.filter((row) => row.duty === duty).map((row) => row.email);
  return { operator: email("operator"), backup: email("backup") };
}

/**
 * Look for problems and tell someone. Runs every hour, and in the daily check.
 *
 * A problem opens one alert, which closes by itself when a check no longer finds
 * it. Each send is claimed first, so two checks at once cannot send it twice. A
 * failed send is tried again at the next check, and one still open is repeated
 * each day until it is fixed.
 */
export async function checkService() {
  // A full daily cycle with room for a late start, and the last hour for recent spikes.
  const [snapshot, recent] = await Promise.all([getOperationalSnapshot(25 * 60), getOperationalSnapshot(60)]);
  const found = new Map<string, OperationalAlert & { minutes: number }>();
  for (const view of [snapshot, recent]) {
    for (const alert of evaluateAlerts(view)) found.set(alert.key, { ...alert, minutes: view.windowMinutes });
  }
  const alerts = [...found.values()];
  for (const alert of alerts) {
    await db.execute(sql`
      insert into operational_alerts (alert_key, severity, metric, value, threshold, message, window_minutes, open)
      values (${alert.key}, ${alert.severity}, ${alert.metric}, ${alert.value}, ${alert.threshold}, ${alert.message}, ${alert.minutes}, true)
      on conflict (alert_key) where open do update set severity = excluded.severity, value = excluded.value,
        threshold = excluded.threshold, message = excluded.message, window_minutes = excluded.window_minutes`);
  }
  await db.execute(sql`update operational_alerts set open = false, closed_at = now() where open
    ${alerts.length ? sql`and alert_key not in (${sql.join(alerts.map(({ key }) => sql`${key}`), sql`, `)})` : sql``}`);

  const people = await onDuty();
  const claim = async (rows: ReturnType<typeof sql>) => (await db.execute<Row>(rows)).rows;
  const due = await claim(sql`
    update operational_alerts set send_at = now() + interval '50 minutes' where open and send_at <= now() returning ${columns}`);
  const sent = await send(due, snapshot, people.operator);
  if (due.length) {
    await db.execute(sql`update operational_alerts set delivered = ${sent.delivered}, delivery_error = ${sent.error}
        ${sent.delivered ? sql`, delivered_at = now(), send_at = now() + interval '24 hours'` : sql``}
      where id in (${ids(due)})`);
  }

  // Urgent, and nobody has said they are on it.
  const ignored = people.backup.length ? await claim(sql`
    update operational_alerts set escalated_at = now() where open and severity = 'critical' and taken_at is null and escalated_at is null
      and created_at < (now() at time zone 'UTC') - make_interval(hours => ${ESCALATE_HOURS}) returning ${columns}`) : [];
  const escalated = await send(ignored.map((row) => ({ ...row, message: `Nobody has taken this yet. ${row.message}` })), snapshot, people.backup);
  if (ignored.length && !escalated.delivered) {
    await db.execute(sql`update operational_alerts set escalated_at = null where id in (${ids(ignored)})`);
  }

  const failed = [sent, escalated].find((result) => !result.delivered);
  return {
    // A channel that is set up but not working is a fault. One that is not set up is shown on the dashboard.
    ok: !failed || failed.error === NO_CHANNEL,
    snapshot, recent,
    alertsFired: due.map(({ key }) => key),
    open: alerts.map(({ key }) => key),
    escalated: escalated.delivered ? ignored.map(({ key }) => key) : [],
    delivered: !failed, deliveryError: failed?.error ?? null,
  };
}

const ids = (rows: Row[]) => sql.join(rows.map(({ id }) => sql`${id}`), sql`, `);
const send = (rows: Row[], snapshot: Parameters<typeof buildAlertWebhookPayload>[1], people: string[]) =>
  deliverAlerts(rows, rows.length ? buildAlertWebhookPayload(rows, snapshot) : {}, people);

export type OpenAlert = { id: number; severity: string; message: string; since: Date; delivered: boolean; takenBy: string | null };

export async function openAlerts(): Promise<OpenAlert[]> {
  const { rows } = await db.execute<Omit<OpenAlert, "since"> & { since: string }>(sql`
    select a.id, a.severity, a.message, a.created_at at time zone 'UTC' as since, a.delivered,
      case when a.taken_at is not null then coalesce(u.name, 'Former staff') end as "takenBy"
    from operational_alerts a left join "user" u on u.id = a.taken_by
    where a.open order by a.severity, a.created_at`);
  return rows.map((row) => ({ ...row, since: new Date(row.since) }));
}
