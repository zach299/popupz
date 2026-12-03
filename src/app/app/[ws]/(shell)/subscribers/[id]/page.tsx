import Link from "next/link";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { requireWorkspace, can } from "@/lib/workspace/access";
import { subscriberDetail } from "@/lib/audience/service";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { StatusBadge, Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, Td, Th } from "@/components/ui/misc";
import { formatDateTime } from "@/lib/format";
import { SubscriberActions, Tags } from "./actions";

export const metadata = { title: "Subscriber" };

export default async function SubscriberPage(props: PageProps<"/app/[ws]/subscribers/[id]">) {
  const { ws, id } = await props.params;
  const c = await requireWorkspace(ws);
  const d = await subscriberDetail(c.workspace.id, id);
  const s = d.subscriber as Record<string, string | null>;
  const name = [s.first_name, s.last_name].filter(Boolean).join(" ") || s.normalized_email || s.normalized_phone || "Subscriber";
  return (
    <>
      <div className="mb-6 flex flex-wrap items-start gap-3">
        <Button asChild variant="ghost" size="icon" aria-label="Back"><Link href={`/app/${ws}/subscribers`}><ArrowLeft /></Link></Button>
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{name}</h1>
          <div className="text-sm text-text-2">{[s.job_title, s.company].filter(Boolean).join(" at ")}</div>
        </div>
        <div className="ml-auto">
          <SubscriberActions slug={ws} id={id} smsStatus={String(s.sms_subscription_status)} canManage={can(c.membership, "audience.manage")} canDelete={can(c.membership, "audience.delete")} initial={{ firstName: s.first_name, lastName: s.last_name, company: s.company, jobTitle: s.job_title }} />
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Contact" />
            <CardBody className="space-y-2 text-sm">
              <Row k="Email" v={s.normalized_email} />
              <Row k="Mobile" v={s.normalized_phone} />
              <Row k="Time zone" v={s.timezone} />
              <Row k="Source" v={s.source?.replace(/_/g, " ") ?? null} />
              <Row k="Added" v={formatDateTime(s.created_at)} />
              <div className="flex items-center justify-between pt-1">
                <span className="text-text-2">SMS</span>
                <StatusBadge status={String(s.sms_subscription_status)} />
              </div>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Newsletters" />
            <CardBody className="space-y-2 text-sm">
              {d.newsletters.length === 0 && <p className="text-text-2">Not subscribed to any newsletter.</p>}
              {d.newsletters.map((n) => (
                <div key={n.newsletter_id} className="flex items-center justify-between">
                  <span>{n.name}</span>
                  <StatusBadge status={n.status} />
                </div>
              ))}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Tags" />
            <CardBody>
              <Tags slug={ws} id={id} tags={d.tags.map((t) => ({ id: t.id, name: t.name }))} canManage={can(c.membership, "audience.manage")} />
            </CardBody>
          </Card>
          {d.crm.length > 0 && (
            <Card>
              <CardHeader title="CRM" />
              <CardBody className="space-y-2 text-sm">
                {d.crm.map((m, i) => (
                  <div key={i}>
                    <div className="flex items-center justify-between">
                      <span className="capitalize">{m.provider}</span>
                      <StatusBadge status={m.sync_status} />
                    </div>
                    {m.external_record_url && <a href={m.external_record_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs underline">Open record <ExternalLink className="size-3" /></a>}
                    {m.last_error && <div className="text-xs text-danger">{m.last_error}</div>}
                  </div>
                ))}
              </CardBody>
            </Card>
          )}
        </div>
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Consent history" description="Append-only record of what this person saw and agreed to. It can't be edited." />
            <div className="divide-y divide-border">
              {d.consent.length === 0 && <p className="px-5 py-4 text-sm text-text-2">No consent recorded.</p>}
              {d.consent.map((e) => (
                <details key={e.id} className="group px-5 py-3">
                  <summary className="flex cursor-pointer list-none items-center gap-2 text-sm">
                    <Badge tone={e.status === "granted" || e.status === "confirmed" ? "success" : e.status === "revoked" ? "danger" : "neutral"}>{e.channel.toUpperCase()} {e.status}</Badge>
                    <span className="text-text-2">{e.method.replace(/_/g, " ")}</span>
                    <span className="ml-auto text-xs text-text-3">{formatDateTime(e.occurred_at)}</span>
                  </summary>
                  <div className="mt-2 space-y-1.5 rounded-lg bg-surface-2 p-3 text-xs text-text-2">
                    {e.source_url && <div><span className="font-medium text-text">Page:</span> {e.source_url}</div>}
                    {e.checkbox_label && <div><span className="font-medium text-text">Checkbox:</span> {String(e.checkbox_label)}</div>}
                    {e.disclosure_text && <div><span className="font-medium text-text">Disclosure shown:</span> {String(e.disclosure_text)}</div>}
                    {!e.source_url && !e.disclosure_text && <div>No additional evidence for this event type.</div>}
                  </div>
                </details>
              ))}
            </div>
          </Card>
          <Card>
            <CardHeader title="Messages" />
            {d.messages.length === 0 ? (
              <CardBody><p className="text-sm text-text-2">No messages yet.</p></CardBody>
            ) : (
              <Table>
                <thead>
                  <tr><Th>When</Th><Th>Type</Th><Th>Issue</Th><Th>Status</Th></tr>
                </thead>
                <tbody>
                  {d.messages.map((m) => (
                    <tr key={m.id}>
                      <Td className="text-text-2">{formatDateTime(m.created_at)}</Td>
                      <Td>{m.direction === "inbound" ? "Reply" : m.kind.replace(/_/g, " ")}</Td>
                      <Td>{m.campaign_name ?? "—"}</Td>
                      <Td><StatusBadge status={m.status} /></Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
          <Card>
            <CardHeader title="Signups" />
            <CardBody className="space-y-2 text-sm">
              {d.signups.length === 0 && <p className="text-text-2">No signups recorded.</p>}
              {d.signups.map((e, i) => (
                <div key={i} className="flex flex-wrap justify-between gap-2">
                  <span>{e.widget_name ?? "Signup page"}{e.utm_source ? ` · ${e.utm_source}` : ""}{e.utm_campaign ? ` / ${e.utm_campaign}` : ""}</span>
                  <span className="text-xs text-text-3">{formatDateTime(e.occurred_at)}</span>
                </div>
              ))}
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}

function Row({ k, v }: { k: string; v: string | null | undefined }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-text-2">{k}</span>
      <span className="truncate text-right">{v || "—"}</span>
    </div>
  );
}
