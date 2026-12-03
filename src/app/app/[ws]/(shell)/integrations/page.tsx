import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { requireWorkspace, can } from "@/lib/workspace/access";
import { listIntegrations } from "@/lib/crm/service";
import { CRM_CATALOG } from "@/lib/crm/types";
import { WEBHOOK_EVENTS } from "@/lib/webhooks/service";
import { PageHeader } from "@/components/ui/misc";
import { Integrations } from "./integrations";

export const metadata = { title: "Integrations" };

export default async function IntegrationsPage(props: PageProps<"/app/[ws]/integrations">) {
  const { ws } = await props.params;
  const c = await requireWorkspace(ws);
  const id = c.workspace.id;
  const [integrations, endpoints, counts] = await Promise.all([
    listIntegrations(id),
    db()<{ id: string; url: string; description: string | null; events: string[]; status: string; secret_prefix: string; failed_24h: number }[]>`
      select e.id, e.url, e.description, e.events, e.status, e.secret_prefix,
        (select count(*)::int from webhook_deliveries d where d.endpoint_id = e.id and d.status = 'failed' and d.created_at > now() - interval '24 hours') as failed_24h
      from webhook_endpoints e where e.workspace_id = ${id} order by e.created_at`,
    db()<{ integration_id: string; synced: number; failed: number; review: number }[]>`
      select integration_id, count(*) filter (where sync_status = 'synced')::int as synced, count(*) filter (where sync_status = 'failed')::int as failed,
        count(*) filter (where sync_status = 'needs_review')::int as review
      from crm_contact_mappings where workspace_id = ${id} group by 1`,
  ]);
  return (
    <>
      <PageHeader title="Integrations" description="Send new subscribers and their consent status to the tools your team already uses." />
      <Integrations
        slug={ws}
        canManage={can(c.membership, "integrations.manage")}
        mockMode={env().SIGNAL_MOCK_MODE === true}
        catalog={CRM_CATALOG}
        events={[...WEBHOOK_EVENTS]}
        integrations={integrations.map((i) => {
          const n = counts.find((x) => x.integration_id === i.id);
          const meta = i.provider_account_metadata;
          return { id: i.id, provider: i.provider, status: i.status, account: meta?.accountName ?? (meta?.accountId ? `Account ${meta.accountId}` : null), lastSyncedAt: i.last_synced_at?.toISOString() ?? null, lastError: i.last_error, synced: n?.synced ?? 0, failed: n?.failed ?? 0, review: n?.review ?? 0 };
        })}
        endpoints={endpoints}
      />
    </>
  );
}
