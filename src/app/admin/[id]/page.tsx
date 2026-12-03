import Link from "next/link";
import { adminWorkspaceDetail } from "@/lib/admin/service";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { Table, Td, Th } from "@/components/ui/misc";
import { formatDateTime } from "@/lib/format";
import { requirePlatformAdmin } from "../guard";
import { FlagActions, LimitsForm, PauseControl, SenderControl, TrialControl } from "./controls";

export default async function AdminWorkspace(props: PageProps<"/admin/[id]">) {
  await requirePlatformAdmin();
  const { id } = await props.params;
  const d = await adminWorkspaceDetail(id);
  const w = d.workspace as Record<string, unknown> & { name: string; slug: string; sending_paused: boolean; sending_paused_reason: string | null; limits: Record<string, number>; settings: { approvedTrial?: boolean } };
  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin" className="text-sm text-text-2 hover:text-text">← Workspaces</Link>
        <h1 className="mt-2 text-2xl font-semibold">{w.name}</h1>
        <div className="text-sm text-text-2">{w.slug} · {String(w.plan)} · {String(w.billing_status)}</div>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Sending" />
          <CardBody className="space-y-4">
            <PauseControl workspaceId={id} paused={w.sending_paused} reason={w.sending_paused_reason} />
            <TrialControl workspaceId={id} approved={Boolean(w.settings?.approvedTrial)} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Limits" description="Overrides plan defaults for this workspace." />
          <CardBody><LimitsForm workspaceId={id} limits={w.limits ?? {}} /></CardBody>
        </Card>
      </div>
      <Card>
        <CardHeader title="SMS senders" description="Enable live sending only after verifying the A2P campaign in the provider console." />
        <CardBody className="space-y-4">
          {d.senders.length === 0 && <p className="text-sm text-text-2">No sender connected.</p>}
          {d.senders.map((s) => (
            <SenderControl key={s.id} sender={{ id: s.id, provider: s.provider, phone: s.phone_number, messagingServiceId: s.messaging_service_id, businessName: s.business_name, useCase: s.use_case, registration: s.registration_status, sending: s.sending_status, notes: s.status_notes }} />
          ))}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Abuse flags" />
        {d.flags.length === 0 ? (
          <CardBody><p className="text-sm text-text-2">None.</p></CardBody>
        ) : (
          <Table>
            <thead><tr><Th>When</Th><Th>Kind</Th><Th>Severity</Th><Th>Details</Th><Th>Status</Th><Th /></tr></thead>
            <tbody>
              {d.flags.map((f) => (
                <tr key={f.id}>
                  <Td className="text-text-2">{formatDateTime(f.created_at)}</Td>
                  <Td>{f.kind}</Td>
                  <Td>{f.severity}</Td>
                  <Td className="max-w-xs truncate font-mono text-xs">{JSON.stringify(f.details)}</Td>
                  <Td><StatusBadge status={f.status} /></Td>
                  <Td>{f.status === "open" && <FlagActions flagId={f.id} />}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Members" />
          <CardBody className="space-y-1 text-sm">
            {d.members.map((m) => <div key={m.email} className="flex justify-between"><span>{m.email}</span><span className="text-text-2">{m.role}</span></div>)}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Jobs (7d)" />
          <CardBody className="space-y-1 text-sm">
            {d.jobs.length === 0 && <p className="text-text-2">None.</p>}
            {d.jobs.map((j, i) => <div key={i} className="flex justify-between"><span className="font-mono text-xs">{j.type}</span><span>{j.status}: {j.n}</span></div>)}
          </CardBody>
        </Card>
      </div>
      <Card>
        <CardHeader title="Audit log" />
        <Table>
          <thead><tr><Th>When</Th><Th>Action</Th><Th>Resource</Th><Th>Actor</Th></tr></thead>
          <tbody>
            {d.audits.map((a, i) => (
              <tr key={i}><Td className="text-text-2">{formatDateTime(a.occurred_at)}</Td><Td className="font-mono text-xs">{a.action}</Td><Td>{a.resource_type}</Td><Td>{a.actor_type}</Td></tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}
