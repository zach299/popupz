import Link from "next/link";
import { Users } from "lucide-react";
import { requireWorkspace, can } from "@/lib/workspace/access";
import { listSegments, listSubscribers } from "@/lib/audience/service";
import { FilterSchema, type AudienceFilter } from "@/lib/audience/filters";
import { listNewsletters } from "@/lib/workspace/settings";
import { EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/misc";
import { Card } from "@/components/ui/card";
import { StatusBadge, Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { relativeTime } from "@/lib/format";
import { Filters, ImportButton } from "./tools";

export const metadata = { title: "Subscribers" };

const PAGE = 50;

export default async function SubscribersPage(props: PageProps<"/app/[ws]/subscribers">) {
  const { ws } = await props.params;
  const sp = await props.searchParams;
  const c = await requireWorkspace(ws);
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const [segments, newsletters] = await Promise.all([listSegments(c.workspace.id), listNewsletters(c.workspace.id)]);
  const segment = segments.find((s) => s.id === str("segment"));
  const raw: AudienceFilter = {
    ...(segment ? FilterSchema.parse(segment.filter_specification) : {}),
    ...(str("q") ? { search: str("q") } : {}),
    ...(str("sms") ? { smsStatus: [str("sms") as "subscribed"] } : {}),
    ...(str("newsletter") ? { newsletterId: str("newsletter") } : {}),
  };
  const filter = FilterSchema.safeParse(raw).success ? FilterSchema.parse(raw) : {};
  const page = Math.max(1, Number(str("page")) || 1);
  const { rows, total } = await listSubscribers(c.workspace.id, filter, page, PAGE);
  const base = `/app/${ws}`;
  const qs = (p: number) => {
    const u = new URLSearchParams(Object.entries(sp).filter(([, v]) => typeof v === "string") as [string, string][]);
    u.set("page", String(p));
    return `?${u}`;
  };
  const filtered = Object.keys(filter).length > 0;
  return (
    <>
      <PageHeader
        title="Subscribers"
        description="Everyone who has signed up or been imported. Only people who opted in to SMS themselves can receive issues."
        actions={
          <div className="flex gap-2">
            {can(c.membership, "audience.export") && (
              <Button asChild variant="secondary"><a href={`/api/w/${ws}/subscribers/export?filter=${encodeURIComponent(JSON.stringify(filter))}`}>Export CSV</a></Button>
            )}
            {can(c.membership, "audience.manage") && <ImportButton slug={ws} />}
          </div>
        }
      />
      <Filters slug={ws} segments={segments.map((s) => ({ id: s.id, name: s.name }))} newsletters={newsletters.map((n) => ({ id: n.id, name: n.name }))} filter={filter} canSave={can(c.membership, "audience.manage")} />
      {rows.length === 0 ? (
        <EmptyState icon={<Users />} title={filtered ? "No one matches these filters" : "No subscribers yet"} description={filtered ? "Try removing a filter." : "Publish a popup or signup page and new subscribers appear here."} action={filtered ? undefined : <Button asChild><Link href={`${base}/popups`}>Create a popup</Link></Button>} />
      ) : (
        <Card>
          <Table>
            <thead>
              <tr>
                <Th>Contact</Th>
                <Th>Company</Th>
                <Th>SMS</Th>
                <Th>Newsletters</Th>
                <Th>Source</Th>
                <Th>Added</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id} className="hover:bg-surface-2/50">
                  <Td>
                    <Link href={`${base}/subscribers/${s.id}`} className="font-medium hover:underline">
                      {[s.first_name, s.last_name].filter(Boolean).join(" ") || s.email || s.phone}
                    </Link>
                    <div className="text-xs text-text-3">{[s.email, s.phone].filter(Boolean).join(" · ")}</div>
                  </Td>
                  <Td>
                    {s.company}
                    {s.job_title && <div className="text-xs text-text-3">{s.job_title}</div>}
                  </Td>
                  <Td><StatusBadge status={s.sms_subscription_status} /></Td>
                  <Td className="text-xs">{s.newsletters?.join(", ") ?? "—"}</Td>
                  <Td><Badge>{s.source.replace(/_/g, " ")}</Badge></Td>
                  <Td className="text-text-2">{relativeTime(s.created_at)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <div className="flex items-center justify-between border-t border-border px-4 py-3 text-sm text-text-2">
            <span>{total.toLocaleString()} {total === 1 ? "contact" : "contacts"}</span>
            <div className="flex gap-2">
              {page > 1 && <Button asChild size="sm" variant="secondary"><Link href={qs(page - 1)}>Previous</Link></Button>}
              {page * PAGE < total && <Button asChild size="sm" variant="secondary"><Link href={qs(page + 1)}>Next</Link></Button>}
            </div>
          </div>
        </Card>
      )}
    </>
  );
}
