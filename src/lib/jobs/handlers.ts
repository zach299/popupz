import type { JobHandler } from "./queue";
import { deliverMessage, applyStatusEvent } from "@/lib/sms/send";
import { sendConfirmationRequest } from "@/lib/sms/confirmation";
import { dispatchCampaign, refreshCampaignStatus } from "@/lib/campaigns/service";
import { handleTrigger, runAutomationStep } from "@/lib/automations/service";
import { syncSubscriberToCrm } from "@/lib/crm/service";
import { deliverWebhook, dispatchWebhookEvent } from "@/lib/webhooks/service";
import type { ProviderMessageStatus } from "@/lib/sms/provider";

/* eslint-disable @typescript-eslint/no-explicit-any */
type P = any;

/** Every background job type and its handler. */
export const jobHandlers: Record<string, JobHandler> = {
  "sms.deliver": (p: P) => deliverMessage(p),
  "sms.send_confirmation": (p: P) => sendConfirmationRequest(p),
  "sms.mock_status": async (p: P) => {
    await applyStatusEvent("mock", {
      providerMessageId: p.providerMessageId,
      status: (p.status ?? "delivered") as ProviderMessageStatus,
      errorCode: p.errorCode ?? null,
      priceMicros: 7_900,
      segments: null,
    });
  },
  "campaigns.dispatch": (p: P) => dispatchCampaign(p),
  "campaigns.refresh_status": (p: P) => refreshCampaignStatus(p),
  "automations.trigger": (p: P) => handleTrigger(p),
  "automations.run_step": (p: P) => runAutomationStep(p),
  "crm.sync_subscriber": (p: P, job) => syncSubscriberToCrm(p, job.attempts),
  "webhooks.dispatch": (p: P, job) => dispatchWebhookEvent(p, String(job.id)),
  "webhooks.deliver": (p: P, job) => deliverWebhook(p, job.attempts),
};
