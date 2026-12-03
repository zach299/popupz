import { requireWorkspace, can } from "@/lib/workspace/access";
import { env } from "@/lib/env";
import { getSender, SENDER_STATUS_COPY, senderEligible } from "@/lib/sms/sender";
import { listTestRecipients } from "@/lib/sms/setup";
import { SmsSettings } from "./sms";

export const metadata = { title: "SMS sender" };

export default async function SmsPage(props: PageProps<"/app/[ws]/settings/sms">) {
  const { ws } = await props.params;
  const c = await requireWorkspace(ws);
  const [sender, phones] = await Promise.all([getSender(c.workspace.id), listTestRecipients(c.workspace.id)]);
  return (
    <SmsSettings
      slug={ws}
      workspaceName={c.workspace.name}
      canManage={can(c.membership, "senders.manage")}
      mockMode={env().SIGNAL_MOCK_MODE === true}
      liveEnabled={env().FEATURE_LIVE_SMS === true}
      webhookBase={env().TWILIO_WEBHOOK_BASE_URL ?? env().APP_URL}
      sender={
        sender
          ? {
              id: sender.id,
              provider: sender.provider,
              phone: sender.phone_number,
              messagingServiceId: sender.messaging_service_id,
              accountSid: sender.provider_account_reference,
              businessName: sender.business_name,
              registration: sender.registration_status,
              registrationLabel: SENDER_STATUS_COPY[sender.registration_status].label,
              next: SENDER_STATUS_COPY[sender.registration_status].next,
              sending: sender.sending_status,
              notes: sender.status_notes,
              eligible: senderEligible(sender),
            }
          : null
      }
      testPhones={phones}
    />
  );
}
