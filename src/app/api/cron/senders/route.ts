import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ok, route } from "@/lib/http/api";
import { assertCron } from "@/lib/http/cron";
import { refreshSenderStatus } from "@/lib/sms/setup";
import { logger } from "@/lib/logger";

/** Periodically re-read A2P registration status for non-final Twilio senders (and approved ones, to catch suspensions). */
export const GET = route(async (req: NextRequest, { requestId }) => {
  assertCron(req);
  const senders = await db()<{ id: string; workspace_id: string }[]>`
    select id, workspace_id from sms_senders where provider = 'twilio' and registration_status not in ('disconnected', 'not_configured')
    order by updated_at limit 100`;
  let checked = 0;
  for (const s of senders) {
    try {
      await refreshSenderStatus({ workspaceId: s.workspace_id, senderId: s.id });
      checked++;
    } catch (err) {
      logger.warn("sender status refresh failed", { senderId: s.id, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return ok({ checked }, { requestId });
});
