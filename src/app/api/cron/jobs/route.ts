import type { NextRequest } from "next/server";
import { ok, route } from "@/lib/http/api";
import { assertCron } from "@/lib/http/cron";
import { drainJobs } from "@/lib/jobs/queue";
import { jobHandlers } from "@/lib/jobs/handlers";

/** Drain due jobs within a time budget (for platforms without a long-running worker). */
export const GET = route(async (req: NextRequest, { requestId }) => {
  assertCron(req);
  const started = Date.now();
  let processed = 0;
  while (Date.now() - started < 45_000) {
    const n = await drainJobs(jobHandlers, { maxJobs: 50 });
    processed += n;
    if (n === 0) break;
  }
  return ok({ processed }, { requestId });
});
export const POST = GET;
