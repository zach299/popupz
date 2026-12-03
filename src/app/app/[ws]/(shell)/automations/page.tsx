import { db } from "@/lib/db";
import { requireWorkspace, can } from "@/lib/workspace/access";
import { AUTOMATION_TEMPLATES, listAutomations } from "@/lib/automations/service";
import { listNewsletters } from "@/lib/workspace/settings";
import { PageHeader } from "@/components/ui/misc";
import { Automations } from "./automations";

export const metadata = { title: "Automations" };

export default async function AutomationsPage(props: PageProps<"/app/[ws]/automations">) {
  const { ws } = await props.params;
  const c = await requireWorkspace(ws);
  const [list, newsletters, widgets, stats] = await Promise.all([
    listAutomations(c.workspace.id),
    listNewsletters(c.workspace.id),
    db()<{ id: string; name: string }[]>`select id, name from widgets where workspace_id = ${c.workspace.id} and status <> 'archived' order by name`,
    db()<{ automation_id: string; sent: number; scheduled: number }[]>`
      select automation_id, count(*) filter (where status = 'completed')::int as sent, count(*) filter (where status = 'scheduled')::int as scheduled
      from automation_runs where workspace_id = ${c.workspace.id} group by 1`,
  ]);
  return (
    <>
      <PageHeader title="Automations" description="Texts that go out on their own when someone subscribes — on top of the welcome message each newsletter already sends." />
      <Automations
        slug={ws}
        canManage={can(c.membership, "automations.manage")}
        templates={Object.entries(AUTOMATION_TEMPLATES).map(([key, t]) => ({ key, label: t.label, description: t.description }))}
        newsletters={newsletters.map((n) => ({ id: n.id, name: n.name }))}
        widgets={widgets}
        items={list.map((a) => {
          const s = stats.find((x) => x.automation_id === a.id);
          return { id: a.id, name: a.name, status: a.status, newsletterId: a.newsletter_id ?? newsletters[0]?.id ?? "", trigger: a.trigger_configuration, action: a.action_configuration, sent: s?.sent ?? 0, scheduled: s?.scheduled ?? 0 };
        })}
      />
    </>
  );
}
