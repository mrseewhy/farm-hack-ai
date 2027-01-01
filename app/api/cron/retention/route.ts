import { NextResponse } from "next/server";
import { authorizeCron } from "@/lib/cron";
import { runRetentionCleanup } from "@/lib/retention-service";
import { runScheduled } from "@/lib/scheduled";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Enforced retention worker. Deletes expired conversations, stored photos,
 * telemetry, and error records, in batches until none are left. Protected by CRON_SECRET.
 */
export async function GET(request: Request) {
  const auth = authorizeCron(request.headers.get("authorization"));
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.message },
      { status: auth.status }
    );
  }

  const summary = await runScheduled("retention", () => runRetentionCleanup());
  return NextResponse.json(
    { ok: summary.status === "succeeded", ...summary },
    { headers: { "cache-control": "no-store" } }
  );
}
