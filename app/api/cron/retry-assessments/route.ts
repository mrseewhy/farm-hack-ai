import { NextResponse } from "next/server";
import { authorizeCron } from "@/lib/cron";
import { dropOldGuestSlots } from "@/lib/data/guest-limit";
import { clearPhotos } from "@/lib/data/photo-deletion";
import { RETRY_BATCH } from "@/lib/jobs";
import { processAssessmentJobs } from "@/lib/assessment-service";

export const dynamic = "force-dynamic";
export const maxDuration = 300;
export const runtime = "nodejs";

/**
 * Retry-later worker. Claims due assessment jobs with SKIP LOCKED and runs the
 * same pipeline as the farmer action. Protected by CRON_SECRET. Vercel's free
 * plan runs each schedule once a day, so vercel.json has one for every hour.
 */
export async function GET(request: Request) {
  const auth = authorizeCron(request.headers.get("authorization"));
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.message },
      { status: auth.status }
    );
  }

  // Here because this is the hourly job. The codes should not wait for the daily one.
  await dropOldGuestSlots();
  const summary = await processAssessmentJobs(RETRY_BATCH);
  // Photo files that storage could not delete earlier.
  const photos = await clearPhotos();
  return NextResponse.json(
    { ok: true, ...summary, photos },
    { headers: { "cache-control": "no-store" } }
  );
}
