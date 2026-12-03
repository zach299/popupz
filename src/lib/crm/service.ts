import { db, json } from "@/lib/db";
import { brand } from "@/lib/config/brand";
import { AppError, notFound } from "@/lib/http/errors";
import { PermanentError, RetryableError } from "@/lib/jobs/queue";
import { audit } from "@/lib/audit";
import { deleteSecret, getSecret, putSecret } from "@/lib/secrets";
import { logger } from "@/lib/logger";
import { HubSpotProvider, hubspotRecordUrl } from "./hubspot";
import { MockCrmProvider } from "./mock";
import { CrmAuthError, CrmRateLimitError, NeedsReviewError, type CrmContact, type CrmProvider, type CrmProviderName } from "./types";

export interface IntegrationRow {
  id: string;
  workspace_id: string;
  provider: CrmProviderName | "webhook";
  status: "connected" | "error" | "disconnected" | "expired";
  auth_type: string | null;
  settings: Record<string, unknown>;
  provider_account_metadata: { accountName?: string; accountId?: string };
  last_synced_at: Date | null;
  last_error: string | null;
  last_error_at: Date | null;
  created_at: Date;
}

export async function listIntegrations(workspaceId: string) {
  return db()<IntegrationRow[]>`
    select id, workspace_id, provider, status, auth_type, settings, provider_account_metadata, last_synced_at, last_error, last_error_at, created_at
    from integrations where workspace_id = ${workspaceId} order by created_at`;
}

async function providerFor(i: IntegrationRow): Promise<CrmProvider> {
  if (i.provider === "mock_crm") return new MockCrmProvider();
  if (i.provider === "hubspot") {
    const secret = await getSecret<{ accessToken: string }>(i.workspace_id, "integration", i.id);
    if (!secret?.accessToken) throw new CrmAuthError("HubSpot credentials are missing. Reconnect the integration.");
    return new HubSpotProvider(secret.accessToken);
  }
  throw new PermanentError(`${i.provider} is not available yet`);
}

/** Connect HubSpot with a private app access token. The token is encrypted and never returned. */
export async function connectHubSpot(params: { workspaceId: string; userId: string; accessToken: string; requestId?: string }) {
  const token = params.accessToken.trim();
  if (!/^pat-[a-z0-9]+-[a-f0-9-]{20,}$/i.test(token)) throw new AppError("validation_failed", "That doesn't look like a HubSpot private app access token (it starts with \"pat-\").");
  const provider = new HubSpotProvider(token);
  let info;
  try {
    info = await provider.testConnection();
    await provider.ensureProperties();
  } catch (err) {
    throw new AppError("unprocessable", err instanceof Error ? err.message : "Could not connect to HubSpot.");
  }
  const [row] = await db()<{ id: string }[]>`
    insert into integrations (workspace_id, provider, status, auth_type, provider_account_metadata, connected_by, last_error)
    values (${params.workspaceId}, 'hubspot', 'connected', 'private_app_token', ${json({ accountName: info.accountName, accountId: info.accountId })}, ${params.userId}, null)
    on conflict (workspace_id, provider) do update set status = 'connected', auth_type = excluded.auth_type,
      provider_account_metadata = excluded.provider_account_metadata, connected_by = excluded.connected_by, last_error = null, last_error_at = null
    returning id`;
  await putSecret(params.workspaceId, "integration", row!.id, { accessToken: token });
  await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: "integration.connected", resourceType: "integration", resourceId: row!.id, metadata: { provider: "hubspot", account: info.accountId }, requestId: params.requestId });
  return row!.id;
}

/** Connect the clearly labeled demo CRM (mock mode only). */
export async function connectMockCrm(params: { workspaceId: string; userId: string }) {
  const [row] = await db()<{ id: string }[]>`
    insert into integrations (workspace_id, provider, status, auth_type, provider_account_metadata, connected_by)
    values (${params.workspaceId}, 'mock_crm', 'connected', 'none', ${json({ accountName: "Demo CRM (mock)" })}, ${params.userId})
    on conflict (workspace_id, provider) do update set status = 'connected', last_error = null
    returning id`;
  await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: "integration.connected", resourceType: "integration", resourceId: row!.id, metadata: { provider: "mock_crm" } });
  return row!.id;
}

export async function disconnectIntegration(params: { workspaceId: string; userId: string; integrationId: string }) {
  const [i] = await db()<{ id: string; provider: string }[]>`select id, provider from integrations where id = ${params.integrationId} and workspace_id = ${params.workspaceId}`;
  if (!i) throw notFound("Integration");
  await deleteSecret(params.workspaceId, "integration", i.id);
  await db()`update integrations set status = 'disconnected' where id = ${i.id}`;
  await db()`update jobs set status = 'canceled' where type = 'crm.sync_subscriber' and status = 'queued' and payload ->> 'integrationId' = ${i.id}`;
  await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: "integration.disconnected", resourceType: "integration", resourceId: i.id, metadata: { provider: i.provider } });
}

export async function buildCrmContact(subscriberId: string): Promise<CrmContact | null> {
  const [s] = await db()<{
    normalized_email: string | null;
    normalized_phone: string | null;
    first_name: string | null;
    last_name: string | null;
    company: string | null;
    job_title: string | null;
    website: string | null;
    sms_subscription_status: string;
    sms_consent_at: Date | null;
    last_clicked_at: Date | null;
    source: string;
    first_utm_source: string | null;
    first_utm_campaign: string | null;
    first_widget_name: string | null;
    newsletters: string | null;
    deleted_at: Date | null;
  }[]>`
    select s.normalized_email, s.normalized_phone, s.first_name, s.last_name, s.company, s.job_title, s.website, s.sms_subscription_status,
      s.sms_consent_at, s.last_clicked_at, s.source, s.first_utm_source, s.first_utm_campaign, s.deleted_at,
      (select w.name from widgets w where w.id = s.first_widget_id) as first_widget_name,
      (select string_agg(n.name, '; ' order by n.name) from newsletter_subscriptions ns join newsletters n on n.id = ns.newsletter_id
        where ns.subscriber_id = s.id and ns.status = 'subscribed') as newsletters
    from subscribers s where s.id = ${subscriberId}`;
  if (!s || s.deleted_at) return null;
  const p = brand.crmPropertyPrefix;
  const props: Record<string, string | number | boolean> = { [`${p}_sms_status`]: s.sms_subscription_status, [`${p}_signup_source`]: s.source };
  if (s.newsletters) props[`${p}_newsletters`] = s.newsletters;
  if (s.first_widget_name) props[`${p}_first_popup`] = s.first_widget_name;
  if (s.first_utm_source) props[`${p}_utm_source`] = s.first_utm_source;
  if (s.first_utm_campaign) props[`${p}_utm_campaign`] = s.first_utm_campaign;
  // HubSpot date properties take midnight-UTC epoch millis.
  const day = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  if (s.sms_consent_at) props[`${p}_sms_consent_at`] = day(s.sms_consent_at);
  if (s.last_clicked_at) props[`${p}_last_clicked_at`] = day(s.last_clicked_at);
  return {
    email: s.normalized_email,
    phone: s.normalized_phone,
    firstName: s.first_name,
    lastName: s.last_name,
    company: s.company,
    jobTitle: s.job_title,
    website: s.website,
    properties: props,
  };
}

/** Job: push one subscriber to one CRM integration. */
export async function syncSubscriberToCrm(p: { workspaceId: string; integrationId: string; subscriberId: string; reason?: string }, attempt: number) {
  const [i] = await db()<IntegrationRow[]>`select * from integrations where id = ${p.integrationId} and workspace_id = ${p.workspaceId}`;
  if (!i || i.status === "disconnected") return;
  const [log] = await db()<{ id: string }[]>`
    insert into integration_sync_jobs (workspace_id, integration_id, subscriber_id, status, attempt_count)
    values (${p.workspaceId}, ${i.id}, ${p.subscriberId}, 'running', ${attempt}) returning id`;
  const finish = async (status: string, error: string | null, result?: unknown) => {
    await db()`update integration_sync_jobs set status = ${status}, last_error = ${error}, result = ${result ? json(result) : null}, completed_at = now() where id = ${log!.id}`;
  };
  const setMapping = async (status: string, error: string | null, externalId?: string, url?: string | null) => {
    await db()`
      insert into crm_contact_mappings (workspace_id, subscriber_id, integration_id, external_record_id, external_record_url, sync_status, last_error, last_synced_at)
      values (${p.workspaceId}, ${p.subscriberId}, ${i.id}, ${externalId ?? null}, ${url ?? null}, ${status}, ${error}, ${status === "synced" ? new Date() : null})
      on conflict (integration_id, subscriber_id) do update set
        external_record_id = coalesce(excluded.external_record_id, crm_contact_mappings.external_record_id),
        external_record_url = coalesce(excluded.external_record_url, crm_contact_mappings.external_record_url),
        sync_status = excluded.sync_status, last_error = excluded.last_error,
        last_synced_at = coalesce(excluded.last_synced_at, crm_contact_mappings.last_synced_at)`;
  };

  const contact = await buildCrmContact(p.subscriberId);
  if (!contact) {
    await finish("skipped", "subscriber deleted");
    return;
  }
  try {
    const provider = await providerFor(i);
    const r = await provider.upsertContact(contact);
    const url = i.provider === "hubspot" ? hubspotRecordUrl(i.provider_account_metadata.accountId, r.externalId) : r.url;
    await setMapping("synced", null, r.externalId, url);
    await finish("succeeded", null, { externalId: r.externalId, created: r.created });
    await db()`update integrations set last_synced_at = now(), status = 'connected', last_error = null where id = ${i.id}`;
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 300) : "Unknown error";
    if (err instanceof NeedsReviewError) {
      await setMapping("needs_review", message);
      await finish("needs_review", message);
      return;
    }
    if (err instanceof CrmAuthError) {
      await db()`update integrations set status = 'expired', last_error = ${message}, last_error_at = now() where id = ${i.id}`;
      await setMapping("failed", message);
      await finish("failed", message);
      throw new PermanentError(message);
    }
    await db()`update integrations set last_error = ${message}, last_error_at = now() where id = ${i.id}`;
    await setMapping("failed", message);
    await finish("retrying", message);
    logger.warn("crm sync failed", { integrationId: i.id, provider: i.provider, attempt });
    if (err instanceof CrmRateLimitError) throw new RetryableError(message, err.retryAfterSeconds);
    throw err;
  }
}

/** Re-queue every subscriber whose sync failed or never ran. */
export async function resyncIntegration(params: { workspaceId: string; userId: string; integrationId: string }) {
  const { enqueue } = await import("@/lib/jobs/queue");
  const rows = await db()<{ id: string }[]>`
    select s.id from subscribers s
    left join crm_contact_mappings m on m.subscriber_id = s.id and m.integration_id = ${params.integrationId}
    where s.workspace_id = ${params.workspaceId} and s.deleted_at is null and (m.id is null or m.sync_status = 'failed')
    limit 5000`;
  const ref = Date.now();
  for (const r of rows) {
    await enqueue("crm.sync_subscriber", { workspaceId: params.workspaceId, integrationId: params.integrationId, subscriberId: r.id, reason: "resync" }, { workspaceId: params.workspaceId, idempotencyKey: `crm:${params.integrationId}:${r.id}:resync:${ref}` });
  }
  await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: "integration.resync", resourceType: "integration", resourceId: params.integrationId, metadata: { count: rows.length } });
  return rows.length;
}
