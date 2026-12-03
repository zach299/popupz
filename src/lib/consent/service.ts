import { db, json, type Sql, type Tx } from "@/lib/db";
import { identifierHash } from "@/lib/crypto";
import { enqueue } from "@/lib/jobs/queue";

/**
 * Consent & suppression.
 *
 * - consent_events is append-only evidence.
 * - suppressions block sending regardless of any subscription status. They
 *   are keyed by a workspace-scoped hash so they survive contact deletion and
 *   re-import.
 * - Only a confirmed new opt-in (double opt-in reply or START keyword) can
 *   lift an SMS suppression. Administrators cannot resubscribe a contact.
 */

export type ConsentMethod =
  | "web_form"
  | "signup_page"
  | "double_opt_in_reply"
  | "keyword_start"
  | "keyword_stop"
  | "carrier_opt_out"
  | "admin_unsubscribe"
  | "subscriber_request"
  | "import_verified"
  | "crm_unsubscribe"
  | "free_form_opt_out"
  | "erasure";

export type SuppressionReason =
  | "stop_keyword"
  | "carrier_opt_out"
  | "admin_unsubscribe"
  | "subscriber_request"
  | "complaint"
  | "hard_bounce"
  | "erasure"
  | "free_form_opt_out"
  | "crm_unsubscribe"
  | "invalid_number";

export function smsHash(workspaceId: string, e164: string) {
  return identifierHash(workspaceId, "sms", e164);
}

export async function recordConsentEvent(
  sql: Sql | Tx,
  e: {
    workspaceId: string;
    subscriberId: string | null;
    channel: "sms" | "email";
    program?: string;
    status: "granted" | "pending_confirmation" | "confirmed" | "revoked" | "declined";
    method: ConsentMethod;
    identifier: string;
    widgetId?: string | null;
    widgetVersionId?: string | null;
    signupPageId?: string | null;
    evidence?: Record<string, unknown>;
    occurredAt?: Date;
  },
) {
  const [row] = await sql<{ id: string }[]>`
    insert into consent_events (workspace_id, subscriber_id, channel, messaging_program, status, method, identifier_hash,
                                widget_id, widget_version_id, signup_page_id, evidence_json, occurred_at)
    values (${e.workspaceId}, ${e.subscriberId}, ${e.channel}, ${e.program ?? "marketing"}, ${e.status}, ${e.method},
            ${identifierHash(e.workspaceId, e.channel, e.identifier)}, ${e.widgetId ?? null}, ${e.widgetVersionId ?? null},
            ${e.signupPageId ?? null}, ${json(e.evidence ?? {})}, ${e.occurredAt ?? new Date()})
    returning id`;
  return row!.id;
}

export async function isSmsSuppressed(sql: Sql | Tx, workspaceId: string, e164: string) {
  const [row] = await sql`
    select 1 from suppressions
    where workspace_id = ${workspaceId} and channel = 'sms' and identifier_hash = ${smsHash(workspaceId, e164)} and lifted_at is null
    limit 1`;
  return Boolean(row);
}

/**
 * Opt a phone number out of all SMS for this workspace. Idempotent.
 * Revokes newsletter subscriptions, records evidence, cancels queued sends.
 */
export async function suppressSms(params: {
  workspaceId: string;
  e164: string;
  reason: SuppressionReason;
  method: ConsentMethod;
  evidence?: Record<string, unknown>;
  actorId?: string | null;
}) {
  const hash = smsHash(params.workspaceId, params.e164);
  return db().begin(async (tx) => {
    const subs = await tx<{ id: string }[]>`
      select id from subscribers where workspace_id = ${params.workspaceId} and normalized_phone = ${params.e164}`;
    const subscriberId = subs[0]?.id ?? null;
    const consentId = await recordConsentEvent(tx, {
      workspaceId: params.workspaceId,
      subscriberId,
      channel: "sms",
      status: "revoked",
      method: params.method,
      identifier: params.e164,
      evidence: { ...(params.evidence ?? {}), actorId: params.actorId ?? null },
    });
    await tx`
      insert into suppressions (workspace_id, channel, identifier_hash, messaging_program_scope, reason, source_consent_event_id)
      values (${params.workspaceId}, 'sms', ${hash}, 'all', ${params.reason}, ${consentId})
      on conflict (workspace_id, channel, identifier_hash, messaging_program_scope) where lifted_at is null do nothing`;
    if (subscriberId) {
      await tx`
        update subscribers set sms_subscription_status = 'unsubscribed'
        where id = ${subscriberId}`;
      await tx`
        update newsletter_subscriptions set status = 'unsubscribed', unsubscribed_at = now()
        where subscriber_id = ${subscriberId} and status <> 'unsubscribed'`;
      // Cancel anything queued for this recipient.
      await tx`
        update campaign_recipients set send_status = 'canceled', skip_reason = 'opted_out'
        where subscriber_id = ${subscriberId} and send_status in ('pending', 'queued', 'held_quiet_hours')`;
      await tx`
        update automation_runs set status = 'canceled', skip_reason = 'opted_out', completed_at = now()
        where subscriber_id = ${subscriberId} and status = 'scheduled'`;
      await tx`
        update messages set status = 'canceled', error_message = 'opted_out'
        where subscriber_id = ${subscriberId} and direction = 'outbound' and status = 'created'`;
      await enqueueSubscriberSync(tx, params.workspaceId, subscriberId, "sms_unsubscribed");
    }
    return { subscriberId, consentEventId: consentId };
  });
}

/** Lift a suppression only because of a confirmed, new subscriber-initiated opt-in. */
export async function liftSmsSuppression(tx: Tx, workspaceId: string, e164: string, consentEventId: string) {
  await tx`
    update suppressions set lifted_at = now(), lifted_by_consent_event_id = ${consentEventId}
    where workspace_id = ${workspaceId} and channel = 'sms' and identifier_hash = ${smsHash(workspaceId, e164)}
      and lifted_at is null and reason in ('stop_keyword', 'carrier_opt_out', 'admin_unsubscribe', 'subscriber_request', 'free_form_opt_out', 'crm_unsubscribe')`;
}

/** Recompute the contact-level SMS rollup from newsletter subscriptions. */
export async function refreshSmsRollup(sql: Sql | Tx, subscriberId: string) {
  await sql`
    update subscribers s set sms_subscription_status = case
      when exists (select 1 from newsletter_subscriptions n where n.subscriber_id = s.id and n.status = 'subscribed') then 'subscribed'
      when exists (select 1 from newsletter_subscriptions n where n.subscriber_id = s.id and n.status = 'pending') then 'pending'
      when exists (select 1 from newsletter_subscriptions n where n.subscriber_id = s.id and n.status = 'unsubscribed') then 'unsubscribed'
      else s.sms_subscription_status end
    where s.id = ${subscriberId}`;
}

/**
 * Confirm pending SMS subscriptions for a phone number after a valid
 * double-opt-in reply (or START keyword). Returns the confirmed newsletters.
 */
export async function confirmSmsSubscription(params: { workspaceId: string; e164: string; method: "double_opt_in_reply" | "keyword_start"; inboundMessageId?: string }) {
  return db().begin(async (tx) => {
    const [sub] = await tx<{ id: string }[]>`
      select id from subscribers where workspace_id = ${params.workspaceId} and normalized_phone = ${params.e164} and deleted_at is null`;
    if (!sub) return { confirmed: [] as string[], subscriberId: null };
    const pending = await tx<{ id: string; newsletter_id: string }[]>`
      select id, newsletter_id from newsletter_subscriptions
      where subscriber_id = ${sub.id} and ${params.method === "keyword_start" ? tx`status in ('pending', 'unsubscribed')` : tx`status = 'pending'`}`;
    if (!pending.length) return { confirmed: [] as string[], subscriberId: sub.id };
    const consentId = await recordConsentEvent(tx, {
      workspaceId: params.workspaceId,
      subscriberId: sub.id,
      channel: "sms",
      status: "confirmed",
      method: params.method,
      identifier: params.e164,
      evidence: { inboundMessageId: params.inboundMessageId ?? null, newsletters: pending.map((p) => p.newsletter_id) },
    });
    await liftSmsSuppression(tx, params.workspaceId, params.e164, consentId);
    await tx`
      update newsletter_subscriptions set status = 'subscribed', confirmed_at = now(), unsubscribed_at = null
      where id = any(${pending.map((p) => p.id)})`;
    await tx`update subscribers set sms_confirmed_at = now() where id = ${sub.id}`;
    await refreshSmsRollup(tx, sub.id);
    await enqueueSubscriberSync(tx, params.workspaceId, sub.id, "sms_subscribed");
    for (const p of pending) {
      await enqueue(
        "automations.trigger",
        { workspaceId: params.workspaceId, event: "sms_confirmed", subscriberId: sub.id, newsletterId: p.newsletter_id, reference: consentId },
        { workspaceId: params.workspaceId, idempotencyKey: `auto:confirmed:${consentId}:${p.newsletter_id}` },
        tx,
      );
    }
    return { confirmed: pending.map((p) => p.newsletter_id), subscriberId: sub.id };
  });
}

/** Enqueue CRM + outbound webhook sync for a subscriber change. */
export async function enqueueSubscriberSync(sql: Sql | Tx, workspaceId: string, subscriberId: string, reason: string, reference = `${Date.now()}`) {
  const integrations = await sql<{ id: string; provider: string }[]>`
    select id, provider from integrations where workspace_id = ${workspaceId} and status = 'connected' and provider <> 'webhook'`;
  for (const i of integrations) {
    await enqueue(
      "crm.sync_subscriber",
      { workspaceId, integrationId: i.id, subscriberId, reason },
      { workspaceId, idempotencyKey: `crm:${i.id}:${subscriberId}:${reason}:${reference}` },
      sql,
    );
  }
  const webhookEvent =
    reason === "sms_subscribed" ? "subscriber.sms_subscribed" : reason === "sms_unsubscribed" ? "subscriber.sms_unsubscribed" : reason === "created" ? "subscriber.created" : "subscriber.updated";
  await enqueue(
    "webhooks.dispatch",
    { workspaceId, event: webhookEvent, subscriberId },
    { workspaceId, idempotencyKey: `wh:${webhookEvent}:${subscriberId}:${reference}` },
    sql,
  );
}
