import { z } from "zod";
import { db, json } from "@/lib/db";
import { env } from "@/lib/env";
import { AppError, notFound } from "@/lib/http/errors";
import { randomToken } from "@/lib/crypto";
import { enqueue } from "@/lib/jobs/queue";
import { audit } from "@/lib/audit";
import { slugify } from "@/lib/ids";
import { entitlements } from "@/lib/billing/entitlements";
import { FilterSchema, filterSql, type AudienceFilter } from "@/lib/audience/filters";
import { analyzeSms } from "@/lib/sms/segments";
import { addUtm, extractUrls, renderTemplate, suspiciousLinks, validateTemplate, withComplianceFooter, type MergeContext } from "@/lib/sms/compose";
import { getSender, providerForSender, senderEligible } from "@/lib/sms/sender";
import { createOutboundMessage } from "@/lib/sms/send";

export const CAMPAIGN_TYPES = ["newsletter_issue", "event_invitation", "webinar", "research_report", "product_announcement", "community_update"] as const;

export const AudienceSpecSchema = z.object({
  newsletterId: z.string().uuid(),
  segmentId: z.string().uuid().nullable().optional(),
  filters: FilterSchema.optional(),
});
export type AudienceSpec = z.infer<typeof AudienceSpecSchema>;

export interface CampaignRow {
  id: string;
  workspace_id: string;
  sender_id: string | null;
  newsletter_id: string | null;
  name: string;
  description: string | null;
  type: string;
  slug: string;
  message_body: string;
  audience_specification: AudienceSpec;
  link_tracking: boolean;
  utm_defaults: { source?: string; medium?: string; campaign?: string };
  status: "draft" | "scheduled" | "sending" | "completed" | "partially_completed" | "canceled" | "failed";
  scheduled_at: Date | null;
  started_at: Date | null;
  completed_at: Date | null;
  estimate: CampaignEstimate | null;
  review_flags: ReviewFlag[];
  created_at: Date;
  updated_at: Date;
}

export interface ReviewFlag {
  kind: string;
  severity: "info" | "warning" | "blocking";
  message: string;
}

export interface AudienceBreakdown {
  matched: number;
  eligible: number;
  suppressed: number;
  unconfirmed: number;
  unsubscribed: number;
  other: number;
}

export interface CampaignEstimate {
  breakdown: AudienceBreakdown;
  segmentsPerMessage: number;
  encoding: string;
  totalSegments: number;
  estimatedCostMicros: number;
  sampleMessage: string;
}

export async function getCampaign(workspaceId: string, id: string) {
  const [c] = await db()<CampaignRow[]>`select * from campaigns where id = ${id} and workspace_id = ${workspaceId}`;
  if (!c) throw notFound("Campaign");
  return c;
}

async function audienceFilter(workspaceId: string, spec: AudienceSpec): Promise<AudienceFilter> {
  let filters: AudienceFilter = { ...(spec.filters ?? {}) };
  if (spec.segmentId) {
    const [seg] = await db()<{ filter_specification: AudienceFilter }[]>`select filter_specification from segments where id = ${spec.segmentId} and workspace_id = ${workspaceId}`;
    if (!seg) throw notFound("Segment");
    filters = { ...FilterSchema.parse(seg.filter_specification), ...filters };
  }
  return filters;
}

/** Breakdown of who would receive a send right now. */
export async function audienceBreakdown(workspaceId: string, spec: AudienceSpec): Promise<AudienceBreakdown> {
  const sql = db();
  const f = await audienceFilter(workspaceId, spec);
  const [r] = await sql<AudienceBreakdown[]>`
    with base as (
      select s.id, s.normalized_phone, s.phone_country, n.status,
        exists (
          select 1 from suppressions x
          where x.workspace_id = s.workspace_id and x.channel = 'sms' and x.lifted_at is null
            and x.identifier_hash = encode(digest(s.workspace_id::text || ':sms:' || coalesce(s.normalized_phone, ''), 'sha256'), 'hex')
        ) as suppressed
      from subscribers s
      join newsletter_subscriptions n on n.subscriber_id = s.id and n.newsletter_id = ${spec.newsletterId}
      where ${filterSql(sql, workspaceId, f)}
    )
    select count(*)::int as matched,
      count(*) filter (where status = 'subscribed' and not suppressed and normalized_phone is not null and phone_country = 'US')::int as eligible,
      count(*) filter (where suppressed)::int as suppressed,
      count(*) filter (where status = 'pending' and not suppressed)::int as unconfirmed,
      count(*) filter (where status = 'unsubscribed' and not suppressed)::int as unsubscribed,
      0 as other
    from base`;
  const b = r!;
  b.other = Math.max(0, b.matched - b.eligible - b.suppressed - b.unconfirmed - b.unsubscribed);
  return b;
}

function trackedPlaceholder() {
  return new URL(`/r/${"x".repeat(14)}`, env().APP_URL).toString();
}

export function composeFinal(body: string, opts: { senderName: string; ctx: MergeContext; linkFor?: (url: string) => string }) {
  let rendered = renderTemplate(body, opts.ctx);
  if (opts.linkFor) {
    for (const url of extractUrls(rendered)) rendered = rendered.split(url).join(opts.linkFor(url));
  }
  return withComplianceFooter(rendered, { senderName: opts.senderName, includeOptOut: true });
}

export function reviewFlags(body: string, audienceSize: number): ReviewFlag[] {
  const flags: ReviewFlag[] = [];
  const issues = validateTemplate(body);
  for (const i of issues) flags.push({ kind: "merge_field", severity: "blocking", message: i.message });
  const suspicious = suspiciousLinks(body);
  if (suspicious.length) flags.push({ kind: "suspicious_link", severity: "blocking", message: `Link shorteners and raw IP links are commonly filtered by carriers. Use your own domain: ${suspicious.join(", ")}` });
  if (!body.trim()) flags.push({ kind: "empty", severity: "blocking", message: "Write a message first." });
  const letters = body.replace(/[^A-Za-z]/g, "");
  if (letters.length > 20 && letters === letters.toUpperCase()) flags.push({ kind: "all_caps", severity: "warning", message: "All-caps messages are more likely to be filtered." });
  const info = analyzeSms(body);
  if (info.segments > 3) flags.push({ kind: "long", severity: "warning", message: `This message is ${info.segments} segments. Shorter messages cost less and read better.` });
  if (info.encoding === "UCS-2") flags.push({ kind: "unicode", severity: "warning", message: `Special characters (${info.unicodeCharacters.join(" ")}) switch the message to Unicode, which fits fewer characters per segment.` });
  if (/\b(free money|act now|winner|guaranteed|cash prize|crypto)\b/i.test(body)) flags.push({ kind: "spam_terms", severity: "warning", message: "Phrases like this are often flagged as spam by carriers." });
  if (audienceSize > 1000) flags.push({ kind: "large_audience", severity: "info", message: "Large sends are paced to protect deliverability and may take a while to complete." });
  return flags;
}

export async function estimateCampaign(workspaceId: string, c: Pick<CampaignRow, "message_body" | "audience_specification" | "link_tracking" | "sender_id">): Promise<CampaignEstimate> {
  const [ws] = await db()<{ name: string }[]>`select name from workspaces where id = ${workspaceId}`;
  const [nl] = await db()<{ name: string }[]>`select name from newsletters where id = ${c.audience_specification.newsletterId}`;
  const breakdown = await audienceBreakdown(workspaceId, c.audience_specification);
  const sample = composeFinal(c.message_body, {
    senderName: ws?.name ?? "",
    ctx: { first_name: "Alex", company: "Acme", company_name: ws?.name, newsletter_name: nl?.name, link: "https://example.com" },
    linkFor: c.link_tracking ? () => trackedPlaceholder() : undefined,
  });
  const info = analyzeSms(sample);
  const sender = c.sender_id ? await getSender(workspaceId, c.sender_id) : await getSender(workspaceId);
  const perSegment = sender ? (await providerForSender(sender).catch(() => null))?.estimateSegmentCostMicros() ?? 8_000 : 8_000;
  return {
    breakdown,
    segmentsPerMessage: info.segments,
    encoding: info.encoding,
    totalSegments: info.segments * breakdown.eligible,
    estimatedCostMicros: info.segments * breakdown.eligible * perSegment,
    sampleMessage: sample,
  };
}

export const CampaignInput = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(500).nullable().optional(),
  type: z.enum(CAMPAIGN_TYPES).default("newsletter_issue"),
  senderId: z.string().uuid().nullable().optional(),
  messageBody: z.string().max(1600).default(""),
  audience: AudienceSpecSchema,
  linkTracking: z.boolean().default(true),
  utm: z.object({ source: z.string().max(100).optional(), medium: z.string().max(100).optional(), campaign: z.string().max(100).optional() }).optional(),
});

export async function saveCampaign(params: { workspaceId: string; userId: string; id?: string; input: z.infer<typeof CampaignInput> }) {
  const i = params.input;
  const [nl] = await db()`select 1 from newsletters where id = ${i.audience.newsletterId} and workspace_id = ${params.workspaceId}`;
  if (!nl) throw notFound("Newsletter");
  if (i.senderId) {
    const s = await getSender(params.workspaceId, i.senderId);
    if (!s) throw notFound("Sender");
  }
  const slug = slugify(i.name, 40);
  const utm = { source: i.utm?.source || "sms", medium: i.utm?.medium || "sms", campaign: i.utm?.campaign || slug };
  if (params.id) {
    const existing = await getCampaign(params.workspaceId, params.id);
    if (existing.status !== "draft") throw new AppError("conflict", "Only draft campaigns can be edited. Cancel the schedule first.");
    const [c] = await db()<CampaignRow[]>`
      update campaigns set name = ${i.name}, description = ${i.description ?? null}, type = ${i.type}, sender_id = ${i.senderId ?? null},
        newsletter_id = ${i.audience.newsletterId}, message_body = ${i.messageBody}, audience_specification = ${json(i.audience)},
        link_tracking = ${i.linkTracking}, utm_defaults = ${json(utm)}, slug = ${slug}
      where id = ${existing.id} returning *`;
    return c!;
  }
  const [c] = await db()<CampaignRow[]>`
    insert into campaigns (workspace_id, sender_id, newsletter_id, name, description, type, slug, message_body, audience_specification,
                           link_tracking, utm_defaults, created_by)
    values (${params.workspaceId}, ${i.senderId ?? null}, ${i.audience.newsletterId}, ${i.name}, ${i.description ?? null}, ${i.type}, ${slug},
            ${i.messageBody}, ${json(i.audience)}, ${i.linkTracking}, ${json(utm)}, ${params.userId})
    returning *`;
  return c!;
}

/** Schedule (or send now). Requires explicit confirmation of recipient count. */
export async function scheduleCampaign(params: { workspaceId: string; userId: string; campaignId: string; sendAt: Date | null; confirmedRecipients: number; requestId?: string }) {
  const c = await getCampaign(params.workspaceId, params.campaignId);
  if (c.status !== "draft") throw new AppError("conflict", "This campaign has already been scheduled or sent.");
  const sender = c.sender_id ? await getSender(params.workspaceId, c.sender_id) : await getSender(params.workspaceId);
  if (!sender || !senderEligible(sender)) throw new AppError("conflict", "Your SMS sender isn't approved for live sending yet. You can save this as a draft until it is.");
  const ent = await entitlements(params.workspaceId);
  if (!ent.canSendLive && sender.provider !== "mock") throw new AppError("payment_required", "An active subscription is required to send campaigns.");
  const [ws] = await db()<{ sending_paused: boolean }[]>`select sending_paused from workspaces where id = ${params.workspaceId}`;
  if (ws?.sending_paused) throw new AppError("forbidden", "Sending is paused for this workspace. Contact support.");
  const estimate = await estimateCampaign(params.workspaceId, { ...c, sender_id: sender.id });
  const flags = reviewFlags(c.message_body, estimate.breakdown.eligible);
  const blocking = flags.filter((f) => f.severity === "blocking");
  if (blocking.length) throw new AppError("unprocessable", blocking.map((f) => f.message).join(" "));
  if (estimate.breakdown.eligible === 0) throw new AppError("unprocessable", "No eligible recipients. Only confirmed, non-suppressed subscribers can receive campaigns.");
  if (estimate.breakdown.eligible > ent.limits.maxRecipientsPerCampaign) {
    throw new AppError("unprocessable", `This send exceeds your per-campaign limit of ${ent.limits.maxRecipientsPerCampaign} recipients. Contact support to raise it.`);
  }
  if (params.confirmedRecipients !== estimate.breakdown.eligible) {
    throw new AppError("conflict", `The audience changed (now ${estimate.breakdown.eligible} eligible recipients). Review and confirm again.`, { estimate });
  }
  const sendAt = params.sendAt && params.sendAt.getTime() > Date.now() ? params.sendAt : new Date();
  await db()`
    update campaigns set status = 'scheduled', scheduled_at = ${sendAt}, sender_id = ${sender.id}, estimate = ${json(estimate)}, review_flags = ${json(flags)}
    where id = ${c.id} and status = 'draft'`;
  await enqueue("campaigns.dispatch", { campaignId: c.id, workspaceId: params.workspaceId }, { workspaceId: params.workspaceId, runAt: sendAt, idempotencyKey: `dispatch:${c.id}:${sendAt.getTime()}` });
  await audit({
    workspaceId: params.workspaceId,
    actorId: params.userId,
    action: params.sendAt ? "campaign.scheduled" : "campaign.send_now",
    resourceType: "campaign",
    resourceId: c.id,
    metadata: { recipients: estimate.breakdown.eligible, estimatedCostMicros: estimate.estimatedCostMicros, sendAt: sendAt.toISOString() },
    requestId: params.requestId,
  });
  return { sendAt, estimate };
}

export async function cancelCampaign(params: { workspaceId: string; userId: string; campaignId: string }) {
  const c = await getCampaign(params.workspaceId, params.campaignId);
  if (!["scheduled", "sending"].includes(c.status)) throw new AppError("conflict", "Only scheduled or sending campaigns can be canceled.");
  await db().begin(async (tx) => {
    await tx`update campaigns set status = 'canceled', canceled_at = now() where id = ${c.id}`;
    await tx`update campaign_recipients set send_status = 'canceled', skip_reason = 'campaign_canceled' where campaign_id = ${c.id} and send_status in ('pending', 'queued', 'held_quiet_hours')`;
    await tx`update messages set status = 'canceled', error_message = 'campaign_canceled' where campaign_id = ${c.id} and status = 'created'`;
  });
  await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: "campaign.canceled", resourceType: "campaign", resourceId: c.id });
}

/** Return a scheduled (not yet started) campaign to draft for editing. */
export async function unscheduleCampaign(params: { workspaceId: string; userId: string; campaignId: string }) {
  const c = await getCampaign(params.workspaceId, params.campaignId);
  if (c.status !== "scheduled") throw new AppError("conflict", "Only scheduled campaigns can be returned to draft.");
  const updated = await db()`update campaigns set status = 'draft', scheduled_at = null where id = ${c.id} and status = 'scheduled' returning id`;
  if (!updated.length) throw new AppError("conflict", "The campaign has already started sending.");
}

/** Job: materialize recipients and enqueue paced, idempotent sends. */
export async function dispatchCampaign(payload: { campaignId: string }) {
  const [c] = await db()<CampaignRow[]>`
    update campaigns set status = 'sending', started_at = coalesce(started_at, now())
    where id = ${payload.campaignId} and status = 'scheduled' and scheduled_at <= now() + interval '5 seconds'
    returning *`;
  if (!c) return; // canceled, unscheduled, or already dispatched
  const sender = await getSender(c.workspace_id, c.sender_id);
  if (!sender || !senderEligible(sender)) {
    await db()`update campaigns set status = 'failed', review_flags = review_flags || ${json([{ kind: "sender", severity: "blocking", message: "Sender was not eligible at send time." }])} where id = ${c.id}`;
    return;
  }
  const ent = await entitlements(c.workspace_id);
  const [ws] = await db()<{ name: string }[]>`select name from workspaces where id = ${c.workspace_id}`;
  const [nl] = await db()<{ id: string; name: string }[]>`select id, name from newsletters where id = ${c.audience_specification.newsletterId}`;
  const sql = db();
  const f = await audienceFilter(c.workspace_id, c.audience_specification);

  // Materialize recipients (idempotent).
  await sql`
    insert into campaign_recipients (workspace_id, campaign_id, subscriber_id, eligibility_status, send_status, skip_reason)
    select s.workspace_id, ${c.id}, s.id,
      case when n.status <> 'subscribed' then n.status
           when s.normalized_phone is null then 'no_phone'
           when coalesce(s.phone_country, '') <> 'US' then 'unsupported_country'
           when exists (select 1 from suppressions x where x.workspace_id = s.workspace_id and x.channel = 'sms' and x.lifted_at is null
                  and x.identifier_hash = encode(digest(s.workspace_id::text || ':sms:' || s.normalized_phone, 'sha256'), 'hex')) then 'suppressed'
           else 'eligible' end,
      'pending', null
    from subscribers s
    join newsletter_subscriptions n on n.subscriber_id = s.id and n.newsletter_id = ${nl!.id}
    where ${filterSql(sql, c.workspace_id, f)}
    limit ${ent.limits.maxRecipientsPerCampaign}
    on conflict (campaign_id, subscriber_id) do nothing`;
  await sql`update campaign_recipients set send_status = 'skipped', skip_reason = eligibility_status where campaign_id = ${c.id} and eligibility_status <> 'eligible' and send_status = 'pending'`;

  const recipients = await sql<{ id: string; subscriber_id: string; first_name: string | null; last_name: string | null; company: string | null; job_title: string | null; custom_fields: Record<string, unknown> }[]>`
    select r.id, r.subscriber_id, s.first_name, s.last_name, s.company, s.job_title, s.custom_fields
    from campaign_recipients r join subscribers s on s.id = r.subscriber_id
    where r.campaign_id = ${c.id} and r.send_status = 'pending' and r.eligibility_status = 'eligible'
    order by r.created_at`;
  const rate = Math.max(0.1, ent.limits.sendRatePerSecond);
  const start = Date.now();
  let i = 0;
  for (const r of recipients) {
    const linkFor = c.link_tracking
      ? (url: string) => {
          const token = randomToken(10);
          pendingLinks.push({ token, url: addUtm(url, c.utm_defaults) });
          return new URL(`/r/${token}`, env().APP_URL).toString();
        }
      : (url: string) => addUtm(url, c.utm_defaults);
    const pendingLinks: { token: string; url: string }[] = [];
    const body = composeFinal(c.message_body, {
      senderName: ws?.name ?? "",
      ctx: { first_name: r.first_name, last_name: r.last_name, company: r.company, job_title: r.job_title, custom: r.custom_fields, company_name: ws?.name, newsletter_name: nl?.name },
      linkFor,
    });
    await sql.begin(async (tx) => {
      for (const l of pendingLinks) {
        await tx`
          insert into tracked_links (workspace_id, campaign_id, recipient_id, subscriber_id, redirect_token, destination_url)
          values (${c.workspace_id}, ${c.id}, ${r.id}, ${r.subscriber_id}, ${l.token}, ${l.url})`;
      }
      const messageId = await createOutboundMessage(tx, {
        workspaceId: c.workspace_id,
        subscriberId: r.subscriber_id,
        senderId: sender.id,
        kind: "marketing",
        body,
        campaignId: c.id,
        newsletterId: nl!.id,
        idempotencyKey: `campaign:${c.id}:${r.subscriber_id}`,
        runAt: new Date(start + Math.floor((i / rate) * 1000)),
      });
      if (messageId) await tx`update campaign_recipients set send_status = 'queued', message_id = ${messageId} where id = ${r.id}`;
    });
    i++;
  }
  await enqueue("campaigns.refresh_status", { campaignId: c.id }, { workspaceId: c.workspace_id, runAt: new Date(start + Math.ceil((i / rate) * 1000) + 30_000) });
}

/** Job: compute final campaign status once every recipient is terminal. */
export async function refreshCampaignStatus(payload: { campaignId: string }) {
  const [c] = await db()<CampaignRow[]>`select * from campaigns where id = ${payload.campaignId}`;
  if (!c || c.status !== "sending") return;
  const [r] = await db()<{ open: number; failed: number; sent: number }[]>`
    select count(*) filter (where send_status in ('pending', 'queued', 'held_quiet_hours'))::int as open,
           count(*) filter (where send_status = 'failed')::int as failed,
           count(*) filter (where send_status in ('sent', 'delivered'))::int as sent
    from campaign_recipients where campaign_id = ${c.id}`;
  if (!r || r.open > 0) return;
  // Wait until accepted messages have a delivery receipt or 30 minutes pass.
  const status = r.failed > 0 && r.sent === 0 ? "failed" : r.failed > 0 ? "partially_completed" : "completed";
  await db()`update campaigns set status = ${status}, completed_at = now() where id = ${c.id} and status = 'sending'`;
  await checkAbuseThresholds(c.workspace_id, c.id);
}

/** Auto-pause sending when opt-out or failure rates are abnormal. */
export async function checkAbuseThresholds(workspaceId: string, campaignId: string) {
  const ent = await entitlements(workspaceId);
  const [s] = await db()<{ sent: number; failed: number; optouts: number }[]>`
    select count(*) filter (where m.status in ('accepted', 'queued', 'sent', 'delivered', 'undelivered', 'failed'))::int as sent,
           count(*) filter (where m.status in ('failed', 'undelivered'))::int as failed,
           (select count(*)::int from consent_events ce
              join campaign_recipients cr on cr.subscriber_id = ce.subscriber_id and cr.campaign_id = ${campaignId}
              where ce.status = 'revoked' and ce.occurred_at >= (select started_at from campaigns where id = ${campaignId})) as optouts
    from messages m where m.campaign_id = ${campaignId}`;
  if (!s || s.sent < 20) return;
  const reasons: string[] = [];
  if (s.optouts / s.sent > ent.limits.optOutPauseThreshold) reasons.push(`opt-out rate ${(100 * s.optouts / s.sent).toFixed(1)}%`);
  if (s.sent >= 50 && s.failed / s.sent > ent.limits.failurePauseThreshold) reasons.push(`failure rate ${(100 * s.failed / s.sent).toFixed(1)}%`);
  if (!reasons.length) return;
  await db()`update workspaces set sending_paused = true, sending_paused_reason = ${`Automatically paused: ${reasons.join(", ")}`} where id = ${workspaceId}`;
  await db()`insert into abuse_flags (workspace_id, kind, severity, details) values (${workspaceId}, 'auto_pause', 'high', ${json({ campaignId, reasons })})`;
  await audit({ workspaceId, actorType: "system", action: "workspace.sending_auto_paused", resourceType: "campaign", resourceId: campaignId, metadata: { reasons } });
}
