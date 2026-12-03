import Link from "next/link";
import { adminWorkspaces, platformHealth } from "@/lib/admin/service";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { PageHeader, Stat, Table, Td, Th } from "@/components/ui/misc";
import { Input } from "@/components/ui/form";
import { formatMoneyMicros, formatNumber, relativeTime } from "@/lib/format";
import { requirePlatformAdmin } from "./guard";

export default async function AdminHome(props: PageProps<"/admin">) {
  await requirePlatformAdmin();
  const sp = await props.searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const [workspaces, health] = await Promise.all([adminWorkspaces(q), platformHealth()]);
  return (
    <>
      <PageHeader title="Platform" description="Every action here is audited." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Jobs queued" value={formatNumber(health.jobs.queued)} sub={`${health.jobs.overdue} overdue · ${health.jobs.running} running`} />
        <Stat label="Dead jobs (24h)" value={formatNumber(health.jobs.dead_24h)} />
        <Stat label="SMS (30d)" value={formatNumber(health.sms.sent)} sub={`${formatNumber(health.sms.failed)} failed · ${formatMoneyMicros(health.sms.cost)}`} />
        <Stat label="AI (30d)" value={formatNumber(health.ai.n)} sub={`${formatNumber(health.ai.failed)} failed · ${formatMoneyMicros(health.ai.cost)}`} />
      </div>
      {health.deadByType.length > 0 && (
        <Card className="mt-6">
          <CardHeader title="Failed jobs (7d)" />
          <CardBody className="space-y-1 text-sm">
            {health.deadByType.map((d) => (
              <div key={d.type} className="flex gap-3">
                <span className="w-56 font-mono text-xs">{d.type}</span>
                <span className="w-10 tabular-nums">{d.n}</span>
                <span className="truncate text-xs text-text-2">{d.last_error}</span>
              </div>
            ))}
          </CardBody>
        </Card>
      )}
      <Card className="mt-6">
        <CardHeader title="Workspaces" action={<form><Input name="q" defaultValue={q} placeholder="Search" className="h-8 w-56" /></form>} />
        <Table>
          <thead>
            <tr><Th>Workspace</Th><Th>Plan</Th><Th>Sender</Th><Th className="text-right">Subscribers</Th><Th className="text-right">Msgs 30d</Th><Th>Flags</Th><Th>Created</Th></tr>
          </thead>
          <tbody>
            {workspaces.map((w) => (
              <tr key={w.id}>
                <Td>
                  <Link href={`/admin/${w.id}`} className="font-medium hover:underline">{w.name}</Link>
                  <div className="flex gap-1 text-xs text-text-3">{w.slug}{w.is_demo && <Badge>demo</Badge>}{w.sending_paused && <Badge tone="danger">paused</Badge>}</div>
                </Td>
                <Td>{w.plan} · {w.billing_status}</Td>
                <Td>{w.sender_status ? <StatusBadge status={w.sender_status} /> : "—"}</Td>
                <Td className="text-right tabular-nums">{formatNumber(w.subscribers)}</Td>
                <Td className="text-right tabular-nums">{formatNumber(w.messages_30d)}</Td>
                <Td>{w.open_flags ? <Badge tone="warning">{w.open_flags} open</Badge> : "—"}</Td>
                <Td className="text-text-2">{relativeTime(w.created_at)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </>
  );
}
