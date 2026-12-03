import { db, json, type Sql, type Tx } from "@/lib/db";
import { enqueue, PermanentError, RetryableError } from "@/lib/jobs/queue";
import { logger } from "@/lib/logger";
import { sha256 } from "@/lib/crypto";
import { entitlements } from "@/lib/billing/entitlements";
import { isSmsSuppressed, suppressSms } from "@/lib/consent/service";
import { analyzeSms } from "./segments";
import { checkEligibility } from "./eligibility";
import { DEFAULT_QUIET_HOURS, isWithinAllowedHours, nextAllowedTime, type QuietHoursConfig } from "./quiet-hours";
import { getSender, providerForSender, senderEligible, senderTestOnly, statusCallbackUrl } from "./sender";
import { AmbiguousSendError, ProviderRejectedError, type ProviderMessageStatus, type StatusEvent } from "./provider";

export type MessageKind = "marketing" | "transactional" | "confirmation" | "test";

export interface OutboundInput {
  workspaceId: string;
  subscriberId: string | null;
  senderId: string;
  kind: MessageKind;
  body: string;
  idempotencyKey: string;
  campaignId?: string | null;
  automationRunId?: string | null;
  newsletterId?: string | null;
  runAt?: Date;
  /** Test sends only: explicit destination (a verified internal number). */
  testTo?: string;
}

/**
 * Create an outbound message record and schedule delivery. Idempotent by
 * (workspace, idempotencyKey): calling twice never creates two sends.
 */
export async function createOutboundMessage(sql: Sql | Tx, input: OutboundInput) {
  const info = analyzeSms(input.body);
  const sender = await getSender(input.workspaceId, input.senderId);
  const estimate = info.segments * (sender ? (await providerForSender(sender).catch(() => null))?.estimateSegmentCostMicros() ?? 8_000 : 8_000);
  const [row] = await sql<{ id: string }[]>`
    insert into messages (workspace_id, campaign_id, automation_run_id, subscriber_id, sender_id, direction, kind, rendered_body,
                          provider, idempotency_key, status, segment_count, encoding, estimated_cost_micros, to_number_hash)
    values (${input.workspaceId}, ${input.campaignId ?? null}, ${input.automationRunId ?? null}, ${input.subscriberId}, ${input.senderId},
            'outbound', ${input.kind}, ${input.body}, ${sender?.provider ?? null}, ${input.idempotencyKey}, 'created',
            ${info.segments}, ${info.encoding}, ${estimate}, ${input.testTo ? sha256(input.testTo) : null})
    on conflict (workspace_id, idempotency_key) where idempotency_key is not null do nothing
    returning id`;
  if (!row) return null;
  await enqueue(
    "sms.deliver",
    { messageId: row.id, workspaceId: input.workspaceId, newsletterId: input.newsletterId ?? null, testTo: input.testTo ?? null },
    { workspaceId: input.workspaceId, idempotencyKey: `deliver:${row.id}`, runAt: input.runAt, maxAttempts: 40 },
    sql,
  );
  return row.id;
}

interface MessageRow {
  id: string;
  workspace_id: string;
  campaign_id: string | null;
  automation_run_id: string | null;
  subscriber_id: string | null;
  sender_id: string;
  kind: MessageKind;
  rendered_body: string;
  status: string;
  segment_count: number;
  estimated_cost_micros: number;
  submit_attempts: number;
  created_at: Date;
  updated_at: Date;
  provider_message_id: string | null;
  idempotency_key: string | null;
}

async function dailySegmentsUsed(workspaceId: string) {
  const [r] = await db()<{ n: number }[]>`
    select coalesce(sum(segment_count), 0)::int as n from messages
    where workspace_id = ${workspaceId} and direction = 'outbound' and kind = 'marketing'
      and status not in ('created', 'canceled', 'failed') and created_at > now() - interval '24 hours'`;
  return r?.n ?? 0;
}

async function updateRecipient(messageId: string, status: string, reason?: string | null) {
  await db()`
    update campaign_recipients set send_status = ${status}, skip_reason = coalesce(${reason ?? null}, skip_reason)
    where message_id = ${messageId}`;
}

async function cancelMessage(m: MessageRow, reason: string) {
  await db()`update messages set status = 'canceled', error_message = ${reason} where id = ${m.id} and status in ('created', 'unknown', 'submitting')`;
  await updateRecipient(m.id, "skipped", reason);
  if (m.automation_run_id) {
    await db()`update automation_runs set status = 'skipped', skip_reason = ${reason}, completed_at = now() where id = ${m.automation_run_id} and status in ('scheduled', 'running')`;
  }
}

/**
 * Deliver one message. Re-checks every eligibility rule immediately before
 * provider submission. Ambiguous provider outcomes are reconciled before any
 * retry, so a lost response never produces a duplicate send.
 */
export async function deliverMessage(payload: { messageId: string; newsletterId?: string | null; testTo?: string | null }) {
  const [m] = await db()<MessageRow[]>`select * from messages where id = ${payload.messageId}`;
  if (!m) throw new PermanentError("message not found");
  if (!["created", "submitting", "unknown"].includes(m.status)) return; // already handled

  const sender = await getSender(m.workspace_id, m.sender_id);
  if (!sender) {
    await cancelMessage(m, "no_sender");
    return;
  }
  const provider = await providerForSender(sender);

  const [sub] = m.subscriber_id
    ? await db()<{ normalized_phone: string | null; phone_country: string | null; deleted_at: Date | null; timezone: string | null }[]>`
        select normalized_phone, phone_country, deleted_at, timezone from subscribers where id = ${m.subscriber_id}`
    : [];
  const to = payload.testTo ?? sub?.normalized_phone ?? null;

  // Reconcile an ambiguous previous attempt before doing anything else.
  if (m.status === "submitting" || m.status === "unknown") {
    if (to) {
      const found = await provider.findRecent(to, new Date(m.created_at.getTime() - 60_000), m.rendered_body).catch(() => null);
      if (found) {
        await markAccepted(m, sender.provider, found.providerMessageId, found.segments, found.priceMicros, found.status);
        return;
      }
    }
    const age = Date.now() - m.updated_at.getTime();
    if (age < 120_000) throw new RetryableError("awaiting reconciliation window", 60);
    logger.warn("reconciled: provider has no record; resending", { messageId: m.id });
  }

  // Eligibility, evaluated now (not when the campaign was scheduled).
  const [ws] = await db()<{ sending_paused: boolean; settings: { quietHours?: Partial<QuietHoursConfig> } }[]>`
    select sending_paused, settings from workspaces where id = ${m.workspace_id}`;
  const ent = await entitlements(m.workspace_id);
  let subscriptionStatus: "subscribed" | "pending" | "unsubscribed" | "none" = "none";
  if (m.subscriber_id) {
    const newsletterId = payload.newsletterId;
    const [ns] = newsletterId
      ? await db()<{ status: "subscribed" | "pending" | "unsubscribed" }[]>`
          select status from newsletter_subscriptions where subscriber_id = ${m.subscriber_id} and newsletter_id = ${newsletterId}`
      : await db()<{ status: "subscribed" | "pending" | "unsubscribed" }[]>`
          select case when bool_or(status = 'subscribed') then 'subscribed' when bool_or(status = 'pending') then 'pending'
                      when bool_or(status = 'unsubscribed') then 'unsubscribed' end as status
          from newsletter_subscriptions where subscriber_id = ${m.subscriber_id}`;
    subscriptionStatus = ns?.status ?? "none";
  }
  const quiet: QuietHoursConfig = { ...DEFAULT_QUIET_HOURS, ...(ws?.settings?.quietHours ?? {}), enabled: true };
  const now = new Date();
  // Transactional replies (e.g. welcome after confirmation) still require an active subscription.
  const ruleKind: "marketing" | "confirmation" | "test" = m.kind === "test" ? "test" : m.kind === "confirmation" ? "confirmation" : "marketing";
  // A verification code may go to a number that is pending verification; everything else needs a verified number.
  const isVerificationCode = m.idempotency_key?.startsWith("verify-test:") ?? false;
  const verifiedTest = m.kind === "test" && Boolean(payload.testTo) && (await isVerifiedTestRecipient(m.workspace_id, payload.testTo!, isVerificationCode));
  const eligibility = checkEligibility({
    kind: ruleKind,
    hasPhone: Boolean(to),
    phoneCountry: payload.testTo ? "US" : sub?.phone_country,
    deleted: Boolean(sub?.deleted_at),
    subscriptionStatus,
    suppressed: to ? await isSmsSuppressed(db(), m.workspace_id, to) : false,
    senderEligible: senderEligible(sender),
    senderTestOnly: senderTestOnly(sender),
    workspacePaused: Boolean(ws?.sending_paused),
    billingActive: ent.canSendLive || sender.provider === "mock",
    dailyLimitReached: m.kind === "marketing" && (await dailySegmentsUsed(m.workspace_id)) + m.segment_count > ent.limits.dailySegmentLimit,
    withinAllowedHours: m.kind !== "marketing" || isWithinAllowedHours(now, sub?.timezone, quiet),
    verifiedTestRecipient: verifiedTest,
  });
  if (!eligibility.eligible) {
    if (!eligibility.retryable) {
      await cancelMessage(m, eligibility.reason);
      return;
    }
    if (eligibility.reason === "quiet_hours") {
      const next = nextAllowedTime(now, sub?.timezone, quiet);
      await updateRecipient(m.id, "held_quiet_hours");
      throw new RetryableError("quiet hours", next ? Math.max(60, Math.ceil((next.getTime() - now.getTime()) / 1000)) : 3600);
    }
    throw new RetryableError(eligibility.reason, 3600);
  }

  // Managed sending draws down a prepaid balance; it can never go negative.
  if (sender.mode === "managed") {
    const debited = await db()`
      update billing_accounts set messaging_balance_micros = messaging_balance_micros - ${m.estimated_cost_micros}
      where workspace_id = ${m.workspace_id} and messaging_balance_micros >= ${m.estimated_cost_micros}
      returning 1`;
    if (!debited.length) throw new RetryableError("insufficient messaging balance", 3600);
  }

  await db()`update messages set status = 'submitting', submit_attempts = submit_attempts + 1 where id = ${m.id}`;
  try {
    const result = await provider.send({
      to: to!,
      body: m.rendered_body,
      messagingServiceSid: sender.messaging_service_id,
      from: sender.phone_number,
      statusCallbackUrl: sender.provider === "twilio" ? statusCallbackUrl() : null,
    });
    await markAccepted(m, sender.provider, result.providerMessageId, result.segments, result.priceMicros, result.status);
    if (sender.provider === "mock") {
      // Simulated delivery receipt (numbers ending 0000 simulate carrier failure).
      const undelivered = to!.endsWith("0000");
      await enqueue("sms.mock_status", { providerMessageId: result.providerMessageId, status: undelivered ? "undelivered" : "delivered", errorCode: undelivered ? "30003" : null }, { workspaceId: m.workspace_id, runAt: new Date(Date.now() + 1500) });
    }
  } catch (err) {
    if (err instanceof AmbiguousSendError) {
      await db()`update messages set status = 'unknown', error_message = ${err.message.slice(0, 200)} where id = ${m.id}`;
      throw new RetryableError("ambiguous provider response; will reconcile", 120);
    }
    if (err instanceof ProviderRejectedError) {
      if (sender.mode === "managed") await refund(m);
      if (!err.permanent) {
        await db()`update messages set status = 'created', error_code = ${err.code}, error_message = ${err.message.slice(0, 200)} where id = ${m.id}`;
        throw new RetryableError(err.message, 60);
      }
      await db()`update messages set status = 'failed', error_code = ${err.code}, error_message = ${err.message.slice(0, 200)} where id = ${m.id}`;
      await updateRecipient(m.id, "failed", err.code);
      // 21610: recipient has replied STOP to this sender at the provider level.
      if (err.code === "21610" && to) {
        await suppressSms({ workspaceId: m.workspace_id, e164: to, reason: "carrier_opt_out", method: "carrier_opt_out", evidence: { providerErrorCode: err.code, messageId: m.id } });
      }
      if (err.code === "21211" || err.code === "21614") {
        if (to) await suppressSms({ workspaceId: m.workspace_id, e164: to, reason: "invalid_number", method: "carrier_opt_out", evidence: { providerErrorCode: err.code } });
      }
      return;
    }
    if (sender.mode === "managed") await refund(m);
    await db()`update messages set status = 'created' where id = ${m.id}`;
    throw err;
  }
}

async function refund(m: MessageRow) {
  await db()`update billing_accounts set messaging_balance_micros = messaging_balance_micros + ${m.estimated_cost_micros} where workspace_id = ${m.workspace_id}`;
}

async function isVerifiedTestRecipient(workspaceId: string, e164: string, allowPending = false) {
  const [ws] = await db()<{ settings: { testRecipients?: { phone: string; verifiedAt?: string | null }[] } }[]>`select settings from workspaces where id = ${workspaceId}`;
  return Boolean(ws?.settings?.testRecipients?.some((r) => r.phone === e164 && (r.verifiedAt || allowPending)));
}

async function markAccepted(m: MessageRow, provider: string, sid: string, segments: number | null, priceMicros: number | null, status: ProviderMessageStatus) {
  await db().begin(async (tx) => {
    await tx`
      update messages set status = ${status === "accepted" || status === "queued" || status === "sent" || status === "delivered" ? status : "accepted"},
        provider = ${provider}, provider_message_id = ${sid}, sent_at = now(),
        segment_count = coalesce(${segments}, segment_count), reconciled_cost_micros = ${priceMicros}
      where id = ${m.id}`;
    await tx`update campaign_recipients set send_status = 'sent' where message_id = ${m.id}`;
    await tx`
      insert into usage_ledger (workspace_id, usage_type, quantity, amount_micros, external_reference, idempotency_key, metadata)
      values (${m.workspace_id}, 'sms_segment', ${segments ?? m.segment_count}, ${m.estimated_cost_micros}, ${sid}, ${`sms:${m.id}`},
              ${json({ estimated: true, kind: m.kind, campaignId: m.campaign_id })})
      on conflict (workspace_id, idempotency_key) do nothing`;
    if (m.subscriber_id && m.kind === "marketing") {
      await tx`update subscribers set last_campaign_sent_at = now() where id = ${m.subscriber_id}`;
    }
    if (m.automation_run_id) {
      await tx`update automation_runs set status = 'completed', completed_at = now() where id = ${m.automation_run_id} and status in ('scheduled', 'running')`;
    }
  });
}

const STATUS_RANK: Record<string, number> = { created: 0, submitting: 1, unknown: 1, accepted: 2, queued: 3, sending: 4, sent: 5, delivered: 6, undelivered: 6, failed: 6, canceled: 6 };

/** Apply a provider delivery receipt. Duplicate callbacks are no-ops. */
export async function applyStatusEvent(provider: string, ev: StatusEvent) {
  const [m] = await db()<MessageRow[]>`select * from messages where provider = ${provider} and provider_message_id = ${ev.providerMessageId}`;
  if (!m) {
    logger.warn("status callback for unknown message", { provider });
    return { applied: false };
  }
  const ref = `${provider}:${ev.providerMessageId}:${ev.status}`;
  const inserted = await db()`
    insert into message_events (workspace_id, message_id, event_type, provider_event_reference, payload)
    values (${m.workspace_id}, ${m.id}, ${ev.status}, ${ref}, ${json({ errorCode: ev.errorCode })})
    on conflict (provider_event_reference) do nothing
    returning id`;
  if (!inserted.length) return { applied: false, duplicate: true };
  const status = ev.status === "sending" ? "queued" : ev.status;
  if ((STATUS_RANK[status] ?? 0) >= (STATUS_RANK[m.status] ?? 0)) {
    await db()`
      update messages set status = ${status},
        delivered_at = case when ${status} = 'delivered' then now() else delivered_at end,
        error_code = coalesce(${ev.errorCode}, error_code),
        segment_count = coalesce(${ev.segments}, segment_count)
      where id = ${m.id}`;
    const recipientStatus = status === "delivered" ? "delivered" : status === "failed" || status === "undelivered" ? "failed" : null;
    if (recipientStatus) await updateRecipient(m.id, recipientStatus, ev.errorCode);
  }
  if (ev.priceMicros !== null && ev.priceMicros !== undefined) {
    await db()`update messages set reconciled_cost_micros = ${ev.priceMicros} where id = ${m.id}`;
    const delta = ev.priceMicros - Number(m.estimated_cost_micros);
    await db()`
      insert into usage_ledger (workspace_id, usage_type, quantity, amount_micros, external_reference, idempotency_key, metadata)
      values (${m.workspace_id}, 'sms_reconciliation', 0, ${delta}, ${ev.providerMessageId}, ${`reconcile:${m.id}`}, ${json({ estimated: Number(m.estimated_cost_micros), actual: ev.priceMicros })})
      on conflict (workspace_id, idempotency_key) do nothing`;
  }
  if (m.campaign_id) await enqueue("campaigns.refresh_status", { campaignId: m.campaign_id }, { workspaceId: m.workspace_id, idempotencyKey: `refresh:${m.campaign_id}:${Math.floor(Date.now() / 10_000)}` });
  return { applied: true };
}
