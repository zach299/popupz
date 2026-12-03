import Link from "next/link";
import { MousePointerClick } from "lucide-react";
import { requireWorkspace } from "@/lib/workspace/access";
import { widgetStats } from "@/lib/analytics/service";
import { listSites } from "@/lib/sites/service";
import { EmptyState, Notice, PageHeader, Table, Td, Th } from "@/components/ui/misc";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CreateWidgetButton } from "@/components/app/create-widget";
import { formatNumber, formatPercent, relativeTime } from "@/lib/format";
import { PopupRowActions } from "./row-actions";

export const metadata = { title: "Popups" };

const TYPE: Record<string, string> = { modal: "Modal", slide_in: "Slide-in", fullscreen: "Full screen", top_bar: "Top bar", bottom_bar: "Bottom bar", floating_button: "Floating button", inline: "Inline", page: "Page" };

export default async function PopupsPage(props: PageProps<"/app/[ws]/popups">) {
  const { ws } = await props.params;
  const c = await requireWorkspace(ws);
  const [widgets, sites] = await Promise.all([widgetStats(c.workspace.id, 30), listSites(c.workspace.id)]);
  const popups = widgets.filter((w) => w.kind === "popup");
  const verified = sites.some((s) => s.verification_status === "verified");
  return (
    <>
      <PageHeader title="Popups" description="Signup forms that run on your website. Stats cover the last 30 days." actions={<CreateWidgetButton slug={ws} />} />
      {!verified && popups.some((p) => p.status === "published") && (
        <Notice tone="warning" className="mb-4" title="Published popups aren't showing yet" action={<Button asChild size="sm" variant="secondary"><Link href={`/app/${ws}/settings/website`}>Install snippet</Link></Button>}>
          Install and verify the Signal snippet on your website first.
        </Notice>
      )}
      {popups.length === 0 ? (
        <EmptyState icon={<MousePointerClick />} title="No popups yet" description="Design a signup popup with AI or a template. You can preview everything before it goes live." action={<CreateWidgetButton slug={ws} label="Create a popup" />} />
      ) : (
        <Card>
          <Table>
            <thead>
              <tr>
                <Th>Name</Th>
                <Th>Status</Th>
                <Th className="text-right">Views</Th>
                <Th className="text-right">Signups</Th>
                <Th className="text-right">Conversion</Th>
                <Th className="text-right">SMS opt-ins</Th>
                <Th>Updated</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {popups.map((w) => (
                <tr key={w.id} className="hover:bg-surface-2/50">
                  <Td>
                    <Link href={`/app/${ws}/builder/${w.id}`} className="font-medium hover:underline">{w.name}</Link>
                    <div className="text-xs text-text-3">{TYPE[w.type] ?? w.type}</div>
                  </Td>
                  <Td><StatusBadge status={w.status} /></Td>
                  <Td className="text-right tabular-nums">{formatNumber(w.impressions)}</Td>
                  <Td className="text-right tabular-nums">{formatNumber(w.submits)}</Td>
                  <Td className="text-right tabular-nums">{w.impressions ? formatPercent(w.submits / w.impressions) : "—"}</Td>
                  <Td className="text-right tabular-nums">{formatNumber(w.subscribers)}</Td>
                  <Td className="text-text-2">{relativeTime(w.updated_at)}</Td>
                  <Td className="text-right"><PopupRowActions slug={ws} id={w.id} status={w.status} /></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </>
  );
}
