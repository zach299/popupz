import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { getSecret } from "@/lib/secrets";
import { MockSmsProvider } from "./mock";
import { TwilioProvider, type TwilioCredentials } from "./twilio";
import type { SmsProvider } from "./provider";

export interface SenderRow {
  id: string;
  workspace_id: string;
  provider: "twilio" | "mock";
  mode: "byo" | "managed" | "mock";
  provider_account_reference: string | null;
  messaging_service_id: string | null;
  phone_number: string | null;
  business_name: string | null;
  use_case: string | null;
  registration_status:
    | "not_configured"
    | "setup_incomplete"
    | "registration_required"
    | "pending_approval"
    | "approved"
    | "rejected"
    | "suspended"
    | "disconnected";
  sending_status: "disabled" | "test_only" | "enabled";
  status_notes: string | null;
  approved_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export async function getSender(workspaceId: string, senderId?: string | null): Promise<SenderRow | null> {
  const [row] = senderId
    ? await db()<SenderRow[]>`select * from sms_senders where workspace_id = ${workspaceId} and id = ${senderId}`
    : await db()<SenderRow[]>`select * from sms_senders where workspace_id = ${workspaceId} order by (registration_status = 'approved') desc, created_at limit 1`;
  return row ?? null;
}

/** Live (non-test) sending requires an approved registration AND platform enablement. */
export function senderEligible(s: SenderRow | null): boolean {
  if (!s) return false;
  if (s.registration_status !== "approved" || s.sending_status !== "enabled") return false;
  if (s.provider === "mock") return env().SIGNAL_MOCK_MODE === true;
  // Release gate: real provider sends require FEATURE_LIVE_SMS.
  return env().FEATURE_LIVE_SMS === true;
}

export function senderTestOnly(s: SenderRow | null) {
  if (!s) return false;
  if (s.provider === "twilio" && !env().FEATURE_LIVE_SMS) return false;
  return s.sending_status === "test_only" || s.sending_status === "enabled";
}

export async function providerForSender(s: SenderRow): Promise<SmsProvider> {
  if (s.provider === "mock") return new MockSmsProvider();
  const creds = await getSecret<TwilioCredentials>(s.workspace_id, "sms_sender", s.id);
  if (!creds) throw new Error("Sender credentials missing");
  return new TwilioProvider(creds);
}

export function statusCallbackUrl() {
  const base = env().TWILIO_WEBHOOK_BASE_URL ?? env().APP_URL;
  return new URL("/api/webhooks/twilio/status", base).toString();
}

export const SENDER_STATUS_COPY: Record<SenderRow["registration_status"], { label: string; next: string }> = {
  not_configured: { label: "Not configured", next: "Connect your Twilio account and messaging service." },
  setup_incomplete: { label: "Setup incomplete", next: "Add a Messaging Service SID with at least one phone number." },
  registration_required: { label: "Registration required", next: "Register your brand and an A2P 10DLC campaign in Twilio, then re-check." },
  pending_approval: { label: "Pending approval", next: "Carrier/campaign review is in progress. This usually takes several business days." },
  approved: { label: "Approved", next: "Your sender is registered." },
  rejected: { label: "Rejected", next: "Review the rejection reason in Twilio, update your campaign and resubmit." },
  suspended: { label: "Suspended", next: "Sending is suspended. Contact support." },
  disconnected: { label: "Disconnected", next: "Reconnect your Twilio credentials." },
};

/** Map an A2P campaign status from Twilio to our registration status. */
export function registrationFromCampaign(campaignStatus: string | null, hasNumbers: boolean): SenderRow["registration_status"] {
  if (!hasNumbers) return "setup_incomplete";
  switch ((campaignStatus ?? "").toUpperCase()) {
    case "VERIFIED":
      return "approved";
    case "IN_PROGRESS":
    case "PENDING":
      return "pending_approval";
    case "FAILED":
      return "rejected";
    case "SUSPENDED":
      return "suspended";
    case "MOCK":
      return "approved";
    default:
      return "registration_required";
  }
}
