import { db } from "@/lib/db";
import { requireWorkspace, can } from "@/lib/workspace/access";
import { entitlements } from "@/lib/billing/entitlements";
import { PLANS } from "@/lib/billing/plans";
import { stripeConfigured } from "@/lib/billing/stripe";
import { formatDate, formatMoneyMicros, formatNumber } from "@/lib/format";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Notice, Stat } from "@/components/ui/misc";
import { BillingActions } from "./actions";

export const metadata = { title: "Billing" };

export default async function BillingPage(props: PageProps<"/app/[ws]/settings/billing">) {
  const { ws } = await props.params;
  const sp = await props.searchParams;
  const c = await requireWorkspace(ws);
  const id = c.workspace.id;
  const [ent, sub, usage, ai] = await Promise.all([
    entitlements(id),
    db()<{ status: string | null; current_period_end: Date | null; cancel_at_period_end: boolean; trial_end: Date | null; has_sub: boolean }[]>`
      select subscription_status as status, current_period_end, cancel_at_period_end, trial_ends_at as trial_end, stripe_subscription_id is not null as has_sub
      from billing_accounts where workspace_id = ${id}`.then((r) => r[0] ?? null),
    db()<{ segments: number; cost: number }[]>`
      select coalesce(sum(quantity), 0)::int as segments, coalesce(sum(amount_micros), 0)::bigint as cost from usage_ledger
      where workspace_id = ${id} and usage_type = 'sms_segment' and occurred_at >= date_trunc('month', now())`,
    db()<{ n: number }[]>`select count(*)::int as n from ai_generations where workspace_id = ${id} and created_at >= date_trunc('month', now()) and status <> 'rejected'`,
  ]);
  const plan = PLANS[ent.plan];
  return (
    <div className="max-w-3xl space-y-6">
      {sp.checkout === "success" && <Notice tone="success" title="Thanks!">Your plan is being activated. This can take a few seconds.</Notice>}
      <Card>
        <CardHeader title={`${plan.name} plan`} action={<Badge tone={ent.canPublish ? "success" : "neutral"}>{c.workspace.billing_status.replace(/_/g, " ")}</Badge>} description={plan.description} />
        <CardBody className="space-y-4">
          {sub?.trial_end && sub.status === "trialing" && <p className="text-sm">Trial ends {formatDate(sub.trial_end)}.</p>}
          {sub?.current_period_end && sub.status !== "trialing" && <p className="text-sm">{sub.cancel_at_period_end ? "Ends" : "Renews"} {formatDate(sub.current_period_end)}.</p>}
          {ent.reason && <p className="text-sm text-text-2">{ent.reason}</p>}
          {can(c.membership, "billing.manage") ? (
            <BillingActions slug={ws} hasSubscription={Boolean(sub?.has_sub)} configured={stripeConfigured()} plan={ent.plan} />
          ) : (
            <p className="text-sm text-text-2">Only workspace owners and admins can change billing.</p>
          )}
        </CardBody>
      </Card>
      {ent.plan === "free" && (
        <Card>
          <CardHeader title={`Starter — $${PLANS.starter.priceCents / 100}/month`} description={`${PLANS.starter.trialDays}-day free trial.`} />
          <CardBody>
            <ul className="list-inside list-disc space-y-1 text-sm text-text-2">
              <li>Publish popups and hosted signup pages</li>
              <li>Send SMS newsletter issues and automations</li>
              <li>{PLANS.starter.maxNewsletters} newsletters, {PLANS.starter.maxSeats} seats, {formatNumber(PLANS.starter.aiGenerationsPerMonth)} AI generations/month</li>
              <li>HubSpot sync and webhooks</li>
            </ul>
            <p className="mt-3 text-xs text-text-3">SMS carrier costs are paid to your SMS provider (Twilio) directly and aren&apos;t included.</p>
          </CardBody>
        </Card>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Stat label="AI generations this month" value={`${formatNumber(ai[0]?.n ?? 0)} / ${formatNumber(ent.aiGenerationsPerMonth)}`} />
        <Stat label="SMS segments this month" value={formatNumber(usage[0]?.segments ?? 0)} sub={`≈ ${formatMoneyMicros(Number(usage[0]?.cost ?? 0))} carrier cost (estimate)`} />
      </div>
    </div>
  );
}
