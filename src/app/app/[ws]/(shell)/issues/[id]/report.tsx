"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { Notice, Stat, Table, Td, Th } from "@/components/ui/misc";
import { formatDateTime, formatMoneyMicros, formatNumber, formatPercent } from "@/lib/format";
import type { CampaignEstimate } from "@/lib/campaigns/service";
import { cancelAction, unscheduleAction } from "@/server/actions/campaigns";

interface Props {
  slug: string;
  issue: { id: string; name: string; status: string; body: string; sample: string | null; newsletter: string | null; scheduledAt: string | null; startedAt: string | null; completedAt: string | null; estimate: CampaignEstimate | null };
  report: { recipients: number; skipped: number; queued: number; sent: number; delivered: number; failed: number; canceled: number; clicks: number; uniqueClicks: number; botClicks: number; optOuts: number; segments: number; costMicros: number; skipReasons: { reason: string; n: number }[] };
  links: { url: string; clicks: number }[];
}

const REASONS: Record<string, string> = {
  suppressed: "Opted out (STOP)",
  pending: "Hadn't confirmed",
  unsubscribed: "Unsubscribed",
  no_phone: "No mobile number",
  unsupported_country: "Non-US number",
  campaign_canceled: "Issue canceled",
};

export function Report({ slug, issue, report: r, links }: Props) {
  const router = useRouter();
  const base = `/app/${slug}`;
  const active = issue.status === "sending" || issue.status === "scheduled";

  // Keep numbers fresh while an issue is going out.
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(t);
  }, [active, router]);

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <Button asChild variant="ghost" size="icon" aria-label="Back to issues">
          <Link href={`${base}/issues`}><ArrowLeft /></Link>
        </Button>
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight">{issue.name}</h1>
            <StatusBadge status={issue.status} />
          </div>
          <div className="text-xs text-text-3">
            {issue.newsletter}
            {issue.completedAt ? ` · finished ${formatDateTime(issue.completedAt)}` : issue.startedAt ? ` · started ${formatDateTime(issue.startedAt)}` : issue.scheduledAt ? ` · scheduled for ${formatDateTime(issue.scheduledAt)}` : ""}
          </div>
        </div>
        <div className="ml-auto flex gap-2">
          {issue.status === "scheduled" && <Action label="Move back to draft" run={() => unscheduleAction(slug, issue.id)} done="Back to draft." />}
          {active && <Action danger label={issue.status === "sending" ? "Stop sending" : "Cancel"} confirmText="Stop this issue? Messages not yet sent will be canceled." run={() => cancelAction(slug, issue.id)} done="Canceled." />}
        </div>
      </div>

      {issue.status === "scheduled" && (
        <Notice tone="info" className="mb-6">
          Scheduled for {formatDateTime(issue.scheduledAt)}{issue.estimate ? ` to about ${formatNumber(issue.estimate.breakdown.eligible)} subscribers` : ""}. The final audience is calculated at send time, so new opt-outs are always respected.
        </Notice>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Delivered" value={formatNumber(r.delivered)} sub={r.sent ? `${formatPercent(r.delivered / r.sent)} of ${formatNumber(r.sent)} sent` : r.queued ? `${formatNumber(r.queued)} queued` : undefined} />
        <Stat label="Clicked" value={formatNumber(r.uniqueClicks)} sub={r.delivered ? `${formatPercent(r.uniqueClicks / r.delivered)} of delivered` : undefined} />
        <Stat label="Opted out" value={formatNumber(r.optOuts)} sub={r.delivered ? `${formatPercent(r.optOuts / r.delivered)} of delivered` : undefined} />
        <Stat label="Carrier cost" value={formatMoneyMicros(r.costMicros)} sub={`${formatNumber(r.segments)} segments`} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Delivery" />
            <CardBody>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
                {(
                  [
                    ["Recipients", r.recipients],
                    ["Queued / held", r.queued],
                    ["Sent", r.sent],
                    ["Delivered", r.delivered],
                    ["Failed", r.failed],
                    ["Skipped", r.skipped],
                    ["Canceled", r.canceled],
                  ] as const
                ).map(([k, v]) => (
                  <div key={k} className="flex justify-between border-b border-border py-1.5">
                    <dt className="text-text-2">{k}</dt>
                    <dd className="tabular-nums">{formatNumber(v)}</dd>
                  </div>
                ))}
              </dl>
              {r.skipReasons.length > 0 && (
                <div className="mt-4">
                  <div className="mb-1 text-xs font-medium text-text-2">Not sent because</div>
                  <ul className="text-sm">
                    {r.skipReasons.map((s) => (
                      <li key={s.reason} className="flex justify-between py-0.5">
                        <span>{REASONS[s.reason] ?? s.reason.replace(/_/g, " ")}</span>
                        <span className="tabular-nums">{formatNumber(s.n)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Links" description={r.botClicks ? `${formatNumber(r.botClicks)} automated clicks (link previews, scanners) excluded.` : "Human clicks only; link previews and scanners are excluded."} />
            {links.length === 0 ? (
              <CardBody><p className="text-sm text-text-2">No tracked links in this issue.</p></CardBody>
            ) : (
              <Table>
                <thead>
                  <tr><Th>Destination</Th><Th className="text-right">Clicks</Th></tr>
                </thead>
                <tbody>
                  {links.map((l) => (
                    <tr key={l.url}>
                      <Td className="max-w-0 truncate font-mono text-xs">{l.url}</Td>
                      <Td className="text-right tabular-nums">{formatNumber(l.clicks)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </div>
        <Card>
          <CardHeader title="Message" />
          <CardBody>
            <div className="rounded-2xl rounded-bl-md bg-[#e9e9eb] px-3 py-2 text-[14px] leading-snug whitespace-pre-wrap text-black">{issue.sample ?? issue.body}</div>
          </CardBody>
        </Card>
      </div>
    </>
  );
}

function Action({ label, run, done, danger, confirmText }: { label: string; run: () => Promise<{ ok: boolean; error?: string }>; done: string; danger?: boolean; confirmText?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant={danger ? "danger" : "secondary"}
      size="sm"
      disabled={busy}
      onClick={async () => {
        if (confirmText && !confirm(confirmText)) return;
        setBusy(true);
        const r = await run();
        setBusy(false);
        if (!r.ok) return toast.error(r.error ?? "Something went wrong.");
        toast.success(done);
        router.refresh();
      }}
    >
      {label}
    </Button>
  );
}
