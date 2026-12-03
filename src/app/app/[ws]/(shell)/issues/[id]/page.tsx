import { requireWorkspace } from "@/lib/workspace/access";
import { getCampaign } from "@/lib/campaigns/service";
import { campaignReport } from "@/lib/analytics/service";
import { db } from "@/lib/db";
import { composerContext } from "../data";
import { Composer } from "../composer";
import { Report } from "./report";

export const metadata = { title: "Issue" };

export default async function IssuePage(props: PageProps<"/app/[ws]/issues/[id]">) {
  const { ws, id } = await props.params;
  const c = await requireWorkspace(ws);
  const camp = await getCampaign(c.workspace.id, id);
  if (camp.status === "draft") {
    const context = await composerContext(c);
    return (
      <Composer
        slug={ws}
        context={context}
        issue={{
          id: camp.id,
          name: camp.name,
          body: camp.message_body,
          newsletterId: camp.audience_specification.newsletterId,
          segmentId: camp.audience_specification.segmentId ?? null,
          linkTracking: camp.link_tracking,
          utmCampaign: camp.utm_defaults.campaign ?? "",
        }}
      />
    );
  }
  const [report, links] = await Promise.all([
    campaignReport(c.workspace.id, id),
    db()<{ url: string; clicks: number }[]>`
      select l.destination_url as url, count(k.id) filter (where k.bot_classification = 'human')::int as clicks
      from tracked_links l left join link_clicks k on k.tracked_link_id = l.id
      where l.campaign_id = ${id} and l.workspace_id = ${c.workspace.id} group by 1 order by 2 desc limit 10`,
  ]);
  const [nl] = await db()<{ name: string }[]>`select name from newsletters where id = ${camp.newsletter_id}`;
  return (
    <Report
      slug={ws}
      issue={{ id: camp.id, name: camp.name, status: camp.status, body: camp.message_body, sample: camp.estimate?.sampleMessage ?? null, newsletter: nl?.name ?? null, scheduledAt: camp.scheduled_at?.toISOString() ?? null, startedAt: camp.started_at?.toISOString() ?? null, completedAt: camp.completed_at?.toISOString() ?? null, estimate: camp.estimate }}
      report={report}
      links={links}
    />
  );
}
