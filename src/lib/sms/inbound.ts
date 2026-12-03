import { db, json } from "@/lib/db";
import { sha256 } from "@/lib/crypto";
import { logger } from "@/lib/logger";
import { normalizePhone } from "@/lib/audience/normalize";
import { confirmSmsSubscription, suppressSms } from "@/lib/consent/service";
import { classifyInbound } from "./keywords";
import { createOutboundMessage } from "./send";
import type { InboundMessage } from "./provider";

/**
 * Handle an inbound SMS (already signature-verified). Idempotent per
 * provider message id.
 */
export async function processInbound(provider: "twilio" | "mock", msg: InboundMessage) {
  const to = normalizePhone(msg.to)?.e164 ?? msg.to;
  const [sender] = await db()<{ id: string; workspace_id: string }[]>`
    select id, workspace_id from sms_senders
    where (messaging_service_id is not null and messaging_service_id = ${msg.messagingServiceSid ?? ""})
       or phone_number = ${to}
    order by (messaging_service_id = ${msg.messagingServiceSid ?? ""}) desc nulls last
    limit 1`;
  if (!sender) {
    logger.warn("inbound message for unknown sender", { provider });
    return { handled: false as const };
  }
  const from = normalizePhone(msg.from);
  if (!from) return { handled: false as const };
  const workspaceId = sender.workspace_id;

  const [sub] = await db()<{ id: string }[]>`
    select id from subscribers where workspace_id = ${workspaceId} and normalized_phone = ${from.e164}`;
  const inserted = await db()<{ id: string }[]>`
    insert into messages (workspace_id, subscriber_id, sender_id, direction, kind, from_number, to_number_hash, rendered_body,
                          provider, provider_message_id, status)
    values (${workspaceId}, ${sub?.id ?? null}, ${sender.id}, 'inbound', 'inbound', ${null}, ${sha256(to)}, ${msg.body.slice(0, 1600)},
            ${provider}, ${msg.providerMessageId}, 'received')
    on conflict (provider, provider_message_id) where provider_message_id is not null do nothing
    returning id`;
  if (!inserted.length) return { handled: true as const, duplicate: true };
  const messageId = inserted[0]!.id;

  const intent = msg.optOutType === "STOP" ? "opt_out" : msg.optOutType === "START" ? "opt_in" : msg.optOutType === "HELP" ? "help" : classifyInbound(msg.body);
  await db()`update messages set error_message = ${`intent:${intent}`} where id = ${messageId}`;

  switch (intent) {
    case "opt_out":
      await suppressSms({ workspaceId, e164: from.e164, reason: "stop_keyword", method: "keyword_stop", evidence: { inboundMessageId: messageId, keyword: msg.body.trim().slice(0, 20) } });
      // Twilio's default opt-out handling already sent the confirmation; mock provider simulates it in the UI.
      break;
    case "free_form_opt_out":
      await suppressSms({ workspaceId, e164: from.e164, reason: "free_form_opt_out", method: "free_form_opt_out", evidence: { inboundMessageId: messageId } });
      await db()`
        insert into abuse_flags (workspace_id, kind, severity, details)
        values (${workspaceId}, 'free_form_opt_out', 'low', ${json({ messageId, note: "Free-form opt-out detected and suppressed automatically. Review if this was a misclassification." })})`;
      break;
    case "opt_in": {
      const r = await confirmSmsSubscription({ workspaceId, e164: from.e164, method: "keyword_start", inboundMessageId: messageId });
      return { handled: true as const, intent, confirmed: r.confirmed };
    }
    case "confirm": {
      const r = await confirmSmsSubscription({ workspaceId, e164: from.e164, method: "double_opt_in_reply", inboundMessageId: messageId });
      if (r.confirmed.length && r.subscriberId) {
        const [nl] = await db()<{ id: string; welcome_message: string | null; name: string }[]>`
          select id, welcome_message, name from newsletters where id = ${r.confirmed[0]!}`;
        if (nl?.welcome_message) {
          await createOutboundMessage(db(), {
            workspaceId,
            subscriberId: r.subscriberId,
            senderId: sender.id,
            kind: "transactional",
            body: nl.welcome_message,
            idempotencyKey: `welcome-confirmed:${messageId}`,
            newsletterId: nl.id,
          });
        }
      }
      return { handled: true as const, intent, confirmed: r.confirmed };
    }
    default:
      break;
  }
  return { handled: true as const, intent };
}
