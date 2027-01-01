import { NextResponse } from "next/server";
import { authorizeCron } from "@/lib/cron";
import { runScheduled } from "@/lib/scheduled";
import { checkService } from "@/lib/service-alerts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Daily health check. The hourly job makes the same check. This one still runs
 * if the hourly job is the thing that is broken. An alert that could not be
 * delivered makes the run fail, so it also shows as an error in Vercel.
 */
export async function GET(request: Request) {
  const auth = authorizeCron(request.headers.get("authorization"));
  if (!auth.ok) return NextResponse.json({ error: auth.message }, { status: auth.status });

  const result = await runScheduled("health", checkService);
  return NextResponse.json(result, { status: result.ok ? 200 : 502, headers: { "cache-control": "no-store" } });
}
