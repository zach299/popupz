import { z } from "zod";
import { db, type Sql } from "@/lib/db";
import type postgres from "postgres";

/**
 * Audience filter specification, shared by saved segments, the subscriber
 * table and campaign audiences. Compiled to parameterized SQL fragments only.
 */
export const FilterSchema = z
  .object({
    search: z.string().max(200).optional(),
    smsStatus: z.array(z.enum(["none", "pending", "subscribed", "unsubscribed"])).max(4).optional(),
    emailStatus: z.array(z.enum(["none", "subscribed", "unsubscribed"])).max(3).optional(),
    newsletterId: z.string().uuid().optional(),
    tagIds: z.array(z.string().uuid()).max(20).optional(),
    tagMode: z.enum(["any", "all"]).default("any").optional(),
    widgetIds: z.array(z.string().uuid()).max(20).optional(),
    signupPageIds: z.array(z.string().uuid()).max(20).optional(),
    signupFrom: z.string().datetime({ offset: true }).optional(),
    signupTo: z.string().datetime({ offset: true }).optional(),
    company: z.string().max(200).optional(),
    jobTitle: z.string().max(200).optional(),
    utmSource: z.string().max(200).optional(),
    utmCampaign: z.string().max(200).optional(),
    crm: z
      .array(z.object({ key: z.string().regex(/^[a-zA-Z0-9_.-]{1,80}$/), op: z.enum(["equals", "contains", "exists"]), value: z.string().max(200).default("") }))
      .max(10)
      .optional(),
    clickedWithinDays: z.number().int().min(1).max(365).optional(),
    notClickedWithinDays: z.number().int().min(1).max(365).optional(),
  })
  .strict();
export type AudienceFilter = z.infer<typeof FilterSchema>;

export function filterSql(sql: Sql, workspaceId: string, f: AudienceFilter): postgres.PendingQuery<postgres.Row[]> {
  const parts: postgres.PendingQuery<postgres.Row[]>[] = [sql`s.workspace_id = ${workspaceId}`, sql`s.deleted_at is null`];
  if (f.search) {
    const q = `%${f.search.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    parts.push(sql`(s.normalized_email ilike ${q} or s.first_name ilike ${q} or s.last_name ilike ${q} or s.company ilike ${q} or s.normalized_phone like ${q})`);
  }
  if (f.smsStatus?.length) parts.push(sql`s.sms_subscription_status = any(${f.smsStatus})`);
  if (f.emailStatus?.length) parts.push(sql`s.email_subscription_status = any(${f.emailStatus})`);
  if (f.newsletterId) parts.push(sql`exists (select 1 from newsletter_subscriptions n where n.subscriber_id = s.id and n.newsletter_id = ${f.newsletterId})`);
  if (f.tagIds?.length) {
    if (f.tagMode === "all") {
      parts.push(sql`(select count(distinct st.tag_id) from subscriber_tags st where st.subscriber_id = s.id and st.tag_id = any(${f.tagIds})) = ${f.tagIds.length}`);
    } else {
      parts.push(sql`exists (select 1 from subscriber_tags st where st.subscriber_id = s.id and st.tag_id = any(${f.tagIds}))`);
    }
  }
  if (f.widgetIds?.length) parts.push(sql`exists (select 1 from signup_events e where e.subscriber_id = s.id and e.widget_id = any(${f.widgetIds}))`);
  if (f.signupPageIds?.length) parts.push(sql`exists (select 1 from signup_events e where e.subscriber_id = s.id and e.signup_page_id = any(${f.signupPageIds}))`);
  if (f.signupFrom) parts.push(sql`s.created_at >= ${new Date(f.signupFrom)}`);
  if (f.signupTo) parts.push(sql`s.created_at <= ${new Date(f.signupTo)}`);
  if (f.company) parts.push(sql`s.company ilike ${`%${f.company}%`}`);
  if (f.jobTitle) parts.push(sql`s.job_title ilike ${`%${f.jobTitle}%`}`);
  if (f.utmSource) parts.push(sql`exists (select 1 from signup_events e where e.subscriber_id = s.id and lower(e.utm_source) = ${f.utmSource.toLowerCase()})`);
  if (f.utmCampaign) parts.push(sql`exists (select 1 from signup_events e where e.subscriber_id = s.id and lower(e.utm_campaign) = ${f.utmCampaign.toLowerCase()})`);
  for (const c of f.crm ?? []) {
    if (c.op === "exists") parts.push(sql`(s.crm_properties ->> ${c.key}) is not null`);
    else if (c.op === "equals") parts.push(sql`lower(s.crm_properties ->> ${c.key}) = ${c.value.toLowerCase()}`);
    else parts.push(sql`(s.crm_properties ->> ${c.key}) ilike ${`%${c.value}%`}`);
  }
  if (f.clickedWithinDays) parts.push(sql`s.last_clicked_at >= now() - make_interval(days => ${f.clickedWithinDays})`);
  if (f.notClickedWithinDays) parts.push(sql`(s.last_clicked_at is null or s.last_clicked_at < now() - make_interval(days => ${f.notClickedWithinDays}))`);
  return parts.reduce((acc, p, i) => (i === 0 ? p : sql`${acc} and ${p}`));
}

export async function countMatching(workspaceId: string, f: AudienceFilter) {
  const sql = db();
  const [r] = await sql<{ n: number }[]>`select count(*)::int as n from subscribers s where ${filterSql(sql, workspaceId, f)}`;
  return r?.n ?? 0;
}
