import Link from "next/link";
import { Send } from "lucide-react";
import { db } from "@/lib/db";
import { requireWorkspace } from "@/lib/workspace/access";
import { EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/misc";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDateTime, formatNumber, relativeTime } from "@/lib/format";

export const metadata = { title: "Issues" };

export default async function IssuesPage(props: PageProps<"/app/[ws]/issues">) {
  const { ws } = await props.params;
  const c = await requireWorkspace(ws);
  const issues = await db()<{ id: string; name: string; status: string; newsletter: string | null; scheduled_at: Date | null; completed_at: Date | null; updated_at: Date; recipients: number; clicks: number }[]>`
    select c.id, c.name, c.status, n.name as newsletter, c.scheduled_at, c.completed_at, c.updated_at,
      (select count(*)::int from campaign_recipients r where r.campaign_id = c.id and r.send_status in ('sent', 'delivered')) as recipients,
      (select count(distinct l.subscriber_id)::int from link_clicks k join tracked_links l on l.id = k.tracked_link_id where l.campaign_id = c.id and k.bot_classification = 'human') as clicks
    from campaigns c left join newsletters n on n.id = c.newsletter_id
    where c.workspace_id = ${c.workspace.id} order by coalesce(c.scheduled_at, c.updated_at) desc limit 200`;
  const base = `/app/${ws}`;
  return (
    <>
      <PageHeader title="Issues" description="Each issue is one text to your newsletter subscribers." actions={<Button asChild><Link href={`${base}/issues/new`}>New issue</Link></Button>} />
      {issues.length === 0 ? (
        <EmptyState icon={<Send />} title="No issues yet" description="Write your first issue. You'll see exactly who it goes to, what it costs and how it looks on a phone before anything is sent." action={<Button asChild><Link href={`${base}/issues/new`}>Write an issue</Link></Button>} />
      ) : (
        <Card>
          <Table>
            <thead>
              <tr>
                <Th>Issue</Th>
                <Th>Status</Th>
                <Th>When</Th>
                <Th className="text-right">Delivered to</Th>
                <Th className="text-right">Clicked</Th>
              </tr>
            </thead>
            <tbody>
              {issues.map((i) => (
                <tr key={i.id} className="hover:bg-surface-2/50">
                  <Td>
                    <Link href={`${base}/issues/${i.id}`} className="font-medium hover:underline">{i.name}</Link>
                    {i.newsletter && <div className="text-xs text-text-3">{i.newsletter}</div>}
                  </Td>
                  <Td><StatusBadge status={i.status} /></Td>
                  <Td className="text-text-2">{i.completed_at ? formatDateTime(i.completed_at) : i.scheduled_at ? formatDateTime(i.scheduled_at) : `Edited ${relativeTime(i.updated_at)}`}</Td>
                  <Td className="text-right tabular-nums">{i.status === "draft" ? "—" : formatNumber(i.recipients)}</Td>
                  <Td className="text-right tabular-nums">{i.status === "draft" ? "—" : formatNumber(i.clicks)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </>
  );
}
