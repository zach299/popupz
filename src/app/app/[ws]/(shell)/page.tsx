import Link from "next/link";
import { ArrowRight, Check, Circle } from "lucide-react";
import { db } from "@/lib/db";
import { requireWorkspace } from "@/lib/workspace/access";
import { overview, widgetStats } from "@/lib/analytics/service";
import { getSender, SENDER_STATUS_COPY } from "@/lib/sms/sender";
import { PageHeader, Stat, Table, Td, Th, EmptyState } from "@/components/ui/misc";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GrowthChart } from "@/components/app/growth-chart";
import { formatNumber, formatPercent, relativeTime, formatDateTime } from "@/lib/format";

export default async function Overview(props: PageProps<"/app/[ws]">) {
  const { ws } = await props.params;
  const c = await requireWorkspace(ws);
  const id = c.workspace.id;
  const [o, widgets, sender, sites, issues] = await Promise.all([
    overview(id, 30),
    widgetStats(id, 30),
    getSender(id),
    db()<{ verification_status: string }[]>`select verification_status from sites where workspace_id = ${id}`,
    db()<{ id: string; name: string; status: string; scheduled_at: Date | null; completed_at: Date | null }[]>`
      select id, name, status, scheduled_at, completed_at from campaigns where workspace_id = ${id} order by created_at desc limit 5`,
  ]);
  const base = `/app/${ws}`;
  const steps = [
    { done: sites.some((s) => s.verification_status === "verified"), label: "Install the snippet on your website", href: `${base}/settings/website` },
    { done: widgets.length > 0, label: "Design your first signup popup", href: `${base}/popups` },
    { done: widgets.some((w) => w.status === "published"), label: "Publish it", href: `${base}/popups` },
    { done: Boolean(sender && sender.registration_status === "approved"), label: sender ? `SMS sender: ${SENDER_STATUS_COPY[sender.registration_status].label}` : "Connect an SMS sender", href: `${base}/settings/sms` },
    { done: issues.some((i) => i.status === "completed"), label: "Send your first issue", href: `${base}/issues/new` },
  ];
  const remaining = steps.filter((s) => !s.done).length;

  return (
    <>
      <PageHeader title="Overview" description="Your SMS newsletter at a glance — last 30 days." actions={<Button asChild><Link href={`${base}/issues/new`}>New issue</Link></Button>} />
      {remaining > 0 && (
        <Card className="mb-6">
          <CardHeader title="Get set up" description={`${steps.length - remaining} of ${steps.length} done`} />
          <CardBody className="grid gap-1 py-3 sm:grid-cols-2">
            {steps.map((s) => (
              <Link key={s.label} href={s.href} className="group flex items-center gap-2.5 rounded-lg px-2 py-2 text-sm hover:bg-surface-2">
                {s.done ? <Check className="size-4 text-success" /> : <Circle className="size-4 text-text-3" />}
                <span className={s.done ? "text-text-3 line-through" : ""}>{s.label}</span>
                {!s.done && <ArrowRight className="ml-auto size-3.5 text-text-3 opacity-0 group-hover:opacity-100" />}
              </Link>
            ))}
          </CardBody>
        </Card>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Confirmed subscribers" value={formatNumber(o.totals.confirmed)} sub={`${formatNumber(o.totals.pending)} awaiting confirmation`} />
        <Stat label="New contacts (30d)" value={formatNumber(o.totals.new_period)} sub={`${formatNumber(o.totals.unsubscribed_period)} opted out`} />
        <Stat label="Popup conversion" value={formatPercent(o.widgets.conversionRate)} sub={`${formatNumber(o.widgets.submits)} signups / ${formatNumber(o.widgets.impressions)} views`} />
        <Stat label="Messages sent (30d)" value={formatNumber(o.messages.sent)} sub={`${formatNumber(o.messages.clicks)} link clicks`} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="New subscribers" description="Contacts captured per day" />
          <CardBody>
            <GrowthChart data={o.daily} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Recent issues" action={<Link href={`${base}/issues`} className="text-xs text-text-2 hover:text-text">View all</Link>} />
          <CardBody className="space-y-1 py-2">
            {issues.length === 0 && <p className="py-6 text-center text-sm text-text-3">No issues yet.</p>}
            {issues.map((i) => (
              <Link key={i.id} href={`${base}/issues/${i.id}`} className="flex items-center justify-between gap-3 rounded-lg px-2 py-2 hover:bg-surface-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{i.name}</div>
                  <div className="text-xs text-text-3">{i.completed_at ? `Sent ${relativeTime(i.completed_at)}` : i.scheduled_at ? `Scheduled ${formatDateTime(i.scheduled_at)}` : "Draft"}</div>
                </div>
                <StatusBadge status={i.status} />
              </Link>
            ))}
          </CardBody>
        </Card>
      </div>
      <div className="mt-6">
        <h2 className="mb-3 text-[15px] font-semibold">Popups & pages</h2>
        {widgets.length === 0 ? (
          <EmptyState title="No popups yet" description="Describe the popup you want and AI will design it in your brand." action={<Button asChild><Link href={`${base}/popups`}>Create a popup</Link></Button>} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Name</Th>
                <Th>Status</Th>
                <Th className="text-right">Views</Th>
                <Th className="text-right">Signups</Th>
                <Th className="text-right">SMS subscribers</Th>
                <Th className="text-right">Conversion</Th>
              </tr>
            </thead>
            <tbody>
              {widgets.slice(0, 8).map((w) => (
                <tr key={w.id} className="hover:bg-surface-2/50">
                  <Td>
                    <Link href={`${base}/builder/${w.id}`} className="font-medium hover:underline">{w.name}</Link>
                    <div className="text-xs text-text-3">{w.kind === "signup_page" ? "Signup page" : w.type.replace("_", " ")}</div>
                  </Td>
                  <Td><StatusBadge status={w.status} /></Td>
                  <Td className="text-right tabular-nums">{formatNumber(w.impressions)}</Td>
                  <Td className="text-right tabular-nums">{formatNumber(w.submits)}</Td>
                  <Td className="text-right tabular-nums">{formatNumber(w.subscribers)}</Td>
                  <Td className="text-right tabular-nums">{w.impressions ? formatPercent(w.submits / w.impressions) : "—"}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </div>
    </>
  );
}
