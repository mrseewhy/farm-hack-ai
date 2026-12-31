const HOUR_MS = 60 * 60_000;

/**
 * A time in Nigeria, such as "4:00 pm" or "4:00 pm tomorrow". Written out here
 * so the phone and the server always match. Only for times in the next day.
 */
export function lagosTime(date: Date, tomorrow: string, now = new Date()): string {
  const lagos = new Date(date.getTime() + HOUR_MS);
  const hour = lagos.getUTCHours();
  const time = `${hour % 12 || 12}:${String(lagos.getUTCMinutes()).padStart(2, "0")} ${hour < 12 ? "am" : "pm"}`;
  return lagos.getUTCDate() === new Date(now.getTime() + HOUR_MS).getUTCDate() ? time : `${time} ${tomorrow}`;
}
