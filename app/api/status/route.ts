import { NextResponse } from "next/server";
import { SCHEDULES } from "@/lib/alerts";
import { lastRuns } from "@/lib/scheduled";

export const dynamic = "force-dynamic";

/**
 * For an outside monitor, which can say that Vunata is down when Vunata cannot.
 * Public, so it says only whether the site, the database and the hourly job are
 * working. The reason is on the staff dashboard.
 */
export async function GET() {
  const ok = await lastRuns().then((runs) => {
    const hourly = runs.find(({ job }) => job === "retry");
    return !!hourly && hourly.hours < SCHEDULES.retry.lateAfterHours && hourly.ok !== false;
  }, () => false);
  return NextResponse.json({ ok }, { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } });
}
