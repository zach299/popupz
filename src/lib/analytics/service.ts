import { db } from "@/lib/db";

/** Aggregate analytics. Counts only; no individual tracking beyond first-party events. */

export async function overview(workspaceId: string, days = 30) {
  const since = new Date(Date.now() - days * 864e5);
  const [totals] = await db()<{
    subscribers: number;
    confirmed: number;
    pending: number;
    new_period: number;
    unsubscribed_period: number;
  }[]>`
    select
      (select count(*)::int from subscribers where workspace_id = ${workspaceId} and deleted_at is null) as subscribers,
      (select count(distinct subscriber_id)::int from newsletter_subscriptions where workspace_id = ${workspaceId} and status = 'subscribed') as confirmed,
      (select count(distinct subscriber_id)::int from newsletter_subscriptions where workspace_id = ${workspaceId} and status = 'pending') as pending,
      (select count(*)::int from subscribers where workspace_id = ${workspaceId} and created_at >= ${since} and deleted_at is null) as new_period,
      (select count(*)::int from consent_events where workspace_id = ${workspaceId} and channel = 'sms' and status = 'revoked' and occurred_at >= ${since}) as unsubscribed_period`;
  const [w] = await db()<{ impressions: number; submits: number }[]>`
    select count(*) filter (where event_type = 'impression')::int as impressions, count(*) filter (where event_type = 'submit')::int as submits
    from widget_events where workspace_id = ${workspaceId} and occurred_at >= ${since}`;
  const [m] = await db()<{ sent: number; delivered: number; failed: number; segments: number }[]>`
    select count(*) filter (where status in ('accepted', 'queued', 'sent', 'delivered', 'undelivered', 'failed'))::int as sent,
           count(*) filter (where status = 'delivered')::int as delivered,
           count(*) filter (where status in ('failed', 'undelivered'))::int as failed,
           coalesce(sum(segment_count) filter (where status in ('accepted', 'queued', 'sent', 'delivered')), 0)::int as segments
    from messages where workspace_id = ${workspaceId} and direction = 'outbound' and created_at >= ${since}`;
  const [clicks] = await db()<{ n: number }[]>`
    select count(*)::int as n from link_clicks where workspace_id = ${workspaceId} and bot_classification = 'human' and occurred_at >= ${since}`;
  const daily = await db()<{ day: string; subscribers: number; impressions: number; submits: number }[]>`
    with days as (select generate_series(date_trunc('day', ${since}::timestamptz), date_trunc('day', now()), interval '1 day') as d)
    select to_char(d, 'YYYY-MM-DD') as day,
      (select count(*)::int from subscribers s where s.workspace_id = ${workspaceId} and s.deleted_at is null and date_trunc('day', s.created_at) = d) as subscribers,
      (select count(*)::int from widget_events e where e.workspace_id = ${workspaceId} and e.event_type = 'impression' and date_trunc('day', e.occurred_at) = d) as impressions,
      (select count(*)::int from widget_events e where e.workspace_id = ${workspaceId} and e.event_type = 'submit' and date_trunc('day', e.occurred_at) = d) as submits
    from days order by d`;
  return {
    totals: totals!,
    widgets: { impressions: w?.impressions ?? 0, submits: w?.submits ?? 0, conversionRate: w?.impressions ? (w.submits / w.impressions) : 0 },
    messages: { ...m!, clicks: clicks?.n ?? 0 },
    daily,
  };
}

export async function widgetStats(workspaceId: string, days = 30) {
  const since = new Date(Date.now() - days * 864e5);
  return db()<{ id: string; name: string; status: string; type: string; kind: string; impressions: number; submits: number; subscribers: number; updated_at: Date }[]>`
    select w.id, w.name, w.status, w.type, w.kind, w.updated_at,
      (select count(*)::int from widget_events e where e.widget_id = w.id and e.event_type = 'impression' and e.occurred_at >= ${since}) as impressions,
      (select count(*)::int from widget_events e where e.widget_id = w.id and e.event_type = 'submit' and e.occurred_at >= ${since}) as submits,
      (select count(distinct e.subscriber_id)::int from signup_events e where e.widget_id = w.id and e.sms_consent_captured and e.occurred_at >= ${since}) as subscribers
    from widgets w where w.workspace_id = ${workspaceId} and w.status <> 'archived'
    order by w.updated_at desc`;
}

export async function campaignReport(workspaceId: string, campaignId: string) {
  const [r] = await db()<{
    recipients: number;
    skipped: number;
    queued: number;
    sent: number;
    delivered: number;
    failed: number;
    canceled: number;
  }[]>`
    select count(*)::int as recipients,
      count(*) filter (where send_status = 'skipped')::int as skipped,
      count(*) filter (where send_status in ('pending', 'queued', 'held_quiet_hours'))::int as queued,
      count(*) filter (where send_status in ('sent', 'delivered', 'failed'))::int as sent,
      count(*) filter (where send_status = 'delivered')::int as delivered,
      count(*) filter (where send_status = 'failed')::int as failed,
      count(*) filter (where send_status = 'canceled')::int as canceled
    from campaign_recipients where campaign_id = ${campaignId} and workspace_id = ${workspaceId}`;
  const [c] = await db()<{ human: number; unique_human: number; bot: number }[]>`
    select count(*) filter (where k.bot_classification = 'human')::int as human,
      count(distinct l.subscriber_id) filter (where k.bot_classification = 'human')::int as unique_human,
      count(*) filter (where k.bot_classification <> 'human')::int as bot
    from link_clicks k join tracked_links l on l.id = k.tracked_link_id where l.campaign_id = ${campaignId} and l.workspace_id = ${workspaceId}`;
  const [o] = await db()<{ n: number }[]>`
    select count(distinct ce.subscriber_id)::int as n from consent_events ce
    join campaign_recipients cr on cr.subscriber_id = ce.subscriber_id and cr.campaign_id = ${campaignId}
    where ce.workspace_id = ${workspaceId} and ce.status = 'revoked' and ce.occurred_at >= (select coalesce(started_at, now()) from campaigns where id = ${campaignId})`;
  const [cost] = await db()<{ segments: number; cost: number }[]>`
    select coalesce(sum(segment_count), 0)::int as segments, coalesce(sum(coalesce(reconciled_cost_micros, estimated_cost_micros)), 0)::bigint as cost
    from messages where campaign_id = ${campaignId} and status not in ('created', 'canceled')`;
  const skipReasons = await db()<{ reason: string; n: number }[]>`
    select coalesce(skip_reason, eligibility_status) as reason, count(*)::int as n from campaign_recipients
    where campaign_id = ${campaignId} and send_status in ('skipped', 'canceled') group by 1 order by 2 desc`;
  return { ...r!, clicks: c!.human, uniqueClicks: c!.unique_human, botClicks: c!.bot, optOuts: o?.n ?? 0, segments: cost?.segments ?? 0, costMicros: Number(cost?.cost ?? 0), skipReasons };
}
