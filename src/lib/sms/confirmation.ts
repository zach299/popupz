import { db } from "@/lib/db";
import { RetryableError } from "@/lib/jobs/queue";
import { getSender, senderEligible } from "./sender";
import { createOutboundMessage } from "./send";
import { renderTemplate } from "./compose";

export const DEFAULT_CONFIRMATION_MESSAGE =
  "{{company_name}}: Reply Y to confirm your subscription to {{newsletter_name}}. Msg frequency varies. Msg & data rates may apply. Reply HELP for help, STOP to cancel.";

/**
 * Job: send the double opt-in request. If no sender is approved yet, wait
 * and retry (the subscriber stays pending and never receives newsletters).
 */
export async function sendConfirmationRequest(p: { workspaceId: string; subscriberId: string; newsletterId: string; consentEventId: string }) {
  const [ns] = await db()<{ status: string }[]>`
    select status from newsletter_subscriptions where subscriber_id = ${p.subscriberId} and newsletter_id = ${p.newsletterId}`;
  if (ns?.status !== "pending") return;
  const sender = await getSender(p.workspaceId);
  if (!sender || !senderEligible(sender)) throw new RetryableError("no approved sender yet", 6 * 3600);
  const [nl] = await db()<{ name: string; confirmation_message: string | null; frequency_label: string | null }[]>`
    select name, confirmation_message, frequency_label from newsletters where id = ${p.newsletterId}`;
  const [ws] = await db()<{ name: string }[]>`select name from workspaces where id = ${p.workspaceId}`;
  let body = renderTemplate(nl?.confirmation_message || DEFAULT_CONFIRMATION_MESSAGE, { newsletter_name: nl?.name, company_name: ws?.name });
  // The request must always explain how to confirm and how to opt out.
  if (!/\breply\s+y\b/i.test(body)) body = `${body} Reply Y to confirm.`;
  if (!/\bstop\b/i.test(body)) body = `${body} Reply STOP to cancel.`;
  await createOutboundMessage(db(), {
    workspaceId: p.workspaceId,
    subscriberId: p.subscriberId,
    senderId: sender.id,
    kind: "confirmation",
    body,
    newsletterId: p.newsletterId,
    idempotencyKey: `confirmation:${p.consentEventId}`,
  });
}
