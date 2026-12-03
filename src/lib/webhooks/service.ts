import { db, json } from "@/lib/db";
import { isProduction } from "@/lib/env";
import { brand } from "@/lib/config/brand";
import { AppError, notFound } from "@/lib/http/errors";
import { enqueue, PermanentError, RetryableError } from "@/lib/jobs/queue";
import { audit } from "@/lib/audit";
import { hmacSha256, randomToken } from "@/lib/crypto";
import { deleteSecret, getSecret, putSecret } from "@/lib/secrets";
import { safeFetch, UnsafeUrlError, validateUrlShape } from "@/lib/net/safe-fetch";

/**
 * Outbound webhooks. Payloads are signed:
 *   X-Signal-Signature: t=<unix>,v1=<hex hmac-sha256(secret, `${t}.${body}`)>
 * Receivers should reject timestamps older than 5 minutes.
 */

export const WEBHOOK_EVENTS = [
  "subscriber.created",
  "subscriber.updated",
  "subscriber.sms_subscribed",
  "subscriber.sms_unsubscribed",
  "popup.submitted",
  "campaign.completed",
] as const;

export function signPayload(secret: string, timestamp: number, body: string) {
  return `t=${timestamp},v1=${hmacSha256(secret, `${timestamp}.${body}`)}`;
}

export async function createWebhookEndpoint(params: { workspaceId: string; userId: string; url: string; events: string[]; description?: string }) {
  const u = validateUrlShape(params.url);
  if (isProduction() && u.protocol !== "https:") throw new AppError("validation_failed", "Webhook URLs must use HTTPS.");
  const events = params.events.filter((e) => (WEBHOOK_EVENTS as readonly string[]).includes(e));
  if (!events.length) throw new AppError("validation_failed", "Choose at least one event.");
  const secret = `whsec_${randomToken(24)}`;
  const [row] = await db()<{ id: string }[]>`
    insert into webhook_endpoints (workspace_id, url, description, events, secret_prefix)
    values (${params.workspaceId}, ${u.toString()}, ${params.description ?? null}, ${events}, ${secret.slice(0, 10)})
    returning id`;
  await putSecret(params.workspaceId, "webhook_endpoint", row!.id, { secret });
  await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: "webhook.created", resourceType: "webhook_endpoint", resourceId: row!.id });
  // The full secret is shown exactly once.
  return { id: row!.id, secret };
}

export async function deleteWebhookEndpoint(params: { workspaceId: string; userId: string; id: string }) {
  const [row] = await db()`delete from webhook_endpoints where id = ${params.id} and workspace_id = ${params.workspaceId} returning id`;
  if (!row) throw notFound("Webhook");
  await deleteSecret(params.workspaceId, "webhook_endpoint", params.id);
  await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: "webhook.deleted", resourceType: "webhook_endpoint", resourceId: params.id });
}

async function subscriberPayload(subscriberId: string) {
  const [s] = await db()`
    select id, normalized_email as email, normalized_phone as phone, first_name, last_name, company, job_title,
      sms_subscription_status, source, first_utm_source, first_utm_campaign, created_at, updated_at
    from subscribers where id = ${subscriberId} and deleted_at is null`;
  return s ?? null;
}

/** Job: fan out one event to each subscribed endpoint (one delivery row + job per endpoint). */
export async function dispatchWebhookEvent(p: { workspaceId: string; event: string; subscriberId?: string; widgetId?: string; campaignId?: string }, jobId: string) {
  const endpoints = await db()<{ id: string }[]>`
    select id from webhook_endpoints where workspace_id = ${p.workspaceId} and status = 'active' and ${p.event} = any(events)`;
  if (!endpoints.length) return;
  const data: Record<string, unknown> = {};
  if (p.subscriberId) data.subscriber = await subscriberPayload(p.subscriberId);
  if (p.widgetId) data.popupId = p.widgetId;
  if (p.campaignId) data.campaignId = p.campaignId;
  const eventId = `evt_${jobId.replace(/-/g, "")}`;
  const payload = { id: eventId, type: p.event, createdAt: new Date().toISOString(), data };
  for (const e of endpoints) {
    const [d] = await db()<{ id: string }[]>`
      insert into webhook_deliveries (workspace_id, endpoint_id, event_type, event_id, payload)
      values (${p.workspaceId}, ${e.id}, ${p.event}, ${eventId}, ${json(payload)})
      on conflict (endpoint_id, event_id) do nothing returning id`;
    if (d) await enqueue("webhooks.deliver", { deliveryId: d.id }, { workspaceId: p.workspaceId, idempotencyKey: `whd:${d.id}`, maxAttempts: 8 });
  }
}

/** Job: POST one delivery. Retries with backoff via the queue; never follows redirects. */
export async function deliverWebhook(p: { deliveryId: string }, attempt: number) {
  const [d] = await db()<{ id: string; workspace_id: string; endpoint_id: string; payload: unknown; status: string; url: string; endpoint_status: string }[]>`
    select d.id, d.workspace_id, d.endpoint_id, d.payload, d.status, e.url, e.status as endpoint_status
    from webhook_deliveries d join webhook_endpoints e on e.id = d.endpoint_id where d.id = ${p.deliveryId}`;
  if (!d || d.status === "succeeded" || d.endpoint_status !== "active") return;
  const secret = await getSecret<{ secret: string }>(d.workspace_id, "webhook_endpoint", d.endpoint_id);
  if (!secret) throw new PermanentError("webhook secret missing");
  const body = JSON.stringify(d.payload);
  const t = Math.floor(Date.now() / 1000);
  try {
    const res = await safeFetch(d.url, {
      method: "POST",
      body,
      maxRedirects: 0,
      timeoutMs: 10_000,
      maxBytes: 4096,
      headers: { "content-type": "application/json", "user-agent": `${brand.name}-Webhooks/1.0`, "x-signal-signature": signPayload(secret.secret, t, body) },
    });
    await db()`update webhook_deliveries set attempt_count = ${attempt}, response_status = ${res.status} where id = ${d.id}`;
    if (res.status >= 200 && res.status < 300) {
      await db()`update webhook_deliveries set status = 'succeeded', delivered_at = now(), last_error = null where id = ${d.id}`;
      return;
    }
    const permanent = res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429;
    await db()`update webhook_deliveries set status = ${permanent ? "failed" : "retrying"}, last_error = ${`HTTP ${res.status}`} where id = ${d.id}`;
    if (permanent) throw new PermanentError(`endpoint returned ${res.status}`);
    throw new RetryableError(`endpoint returned ${res.status}`);
  } catch (err) {
    if (err instanceof PermanentError || err instanceof RetryableError) throw err;
    const message = err instanceof Error ? err.message.slice(0, 200) : "delivery failed";
    await db()`update webhook_deliveries set status = ${err instanceof UnsafeUrlError ? "failed" : "retrying"}, attempt_count = ${attempt}, last_error = ${message} where id = ${d.id}`;
    if (err instanceof UnsafeUrlError) throw new PermanentError(message);
    throw new RetryableError(message);
  }
}
