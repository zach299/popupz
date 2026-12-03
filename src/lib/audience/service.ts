import { z } from "zod";
import { db, json } from "@/lib/db";
import { AppError, notFound } from "@/lib/http/errors";
import { audit } from "@/lib/audit";
import { identifierHash } from "@/lib/crypto";
import { enqueueSubscriberSync, suppressSms } from "@/lib/consent/service";
import { FilterSchema, filterSql, type AudienceFilter } from "./filters";
import { normalizeEmail, normalizePhone } from "./normalize";

export interface SubscriberListRow {
  id: string;
  email: string | null;
  phone: string | null;
  first_name: string | null;
  last_name: string | null;
  company: string | null;
  job_title: string | null;
  sms_subscription_status: string;
  source: string;
  created_at: Date;
  last_clicked_at: Date | null;
  newsletters: string[] | null;
  crm_status: string | null;
}

export async function listSubscribers(workspaceId: string, f: AudienceFilter, page = 1, pageSize = 50) {
  const sql = db();
  const where = filterSql(sql, workspaceId, f);
  const rows = await sql<SubscriberListRow[]>`
    select s.id, s.normalized_email as email, s.normalized_phone as phone, s.first_name, s.last_name, s.company, s.job_title,
      s.sms_subscription_status, s.source, s.created_at, s.last_clicked_at,
      (select array_agg(n.name order by n.name) from newsletter_subscriptions ns join newsletters n on n.id = ns.newsletter_id
        where ns.subscriber_id = s.id and ns.status = 'subscribed') as newsletters,
      (select m.sync_status from crm_contact_mappings m where m.subscriber_id = s.id order by m.last_synced_at desc nulls last limit 1) as crm_status
    from subscribers s where ${where}
    order by s.created_at desc
    limit ${pageSize} offset ${(page - 1) * pageSize}`;
  const [c] = await sql<{ n: number }[]>`select count(*)::int as n from subscribers s where ${where}`;
  return { rows, total: c?.n ?? 0 };
}

export async function subscriberDetail(workspaceId: string, id: string) {
  const [s] = await db()`select * from subscribers where id = ${id} and workspace_id = ${workspaceId} and deleted_at is null`;
  if (!s) throw notFound("Subscriber");
  const [newsletters, consent, signups, messages, tags, crm] = await Promise.all([
    db()`select ns.status, ns.consented_at, ns.confirmed_at, ns.unsubscribed_at, n.id as newsletter_id, n.name
         from newsletter_subscriptions ns join newsletters n on n.id = ns.newsletter_id where ns.subscriber_id = ${id} order by n.name`,
    db()`select id, channel, status, method, widget_id, signup_page_id, occurred_at,
           evidence_json -> 'disclosureText' as disclosure_text, evidence_json -> 'checkboxLabel' as checkbox_label, evidence_json ->> 'sourceUrl' as source_url
         from consent_events where subscriber_id = ${id} order by occurred_at desc limit 50`,
    db()`select e.occurred_at, e.source_url, e.utm_source, e.utm_campaign, w.name as widget_name
         from signup_events e left join widgets w on w.id = e.widget_id where e.subscriber_id = ${id} order by e.occurred_at desc limit 20`,
    db()`select m.id, m.direction, m.kind, m.status, m.created_at, c.name as campaign_name
         from messages m left join campaigns c on c.id = m.campaign_id where m.subscriber_id = ${id} order by m.created_at desc limit 30`,
    db()`select t.id, t.name from subscriber_tags st join tags t on t.id = st.tag_id where st.subscriber_id = ${id}`,
    db()`select i.provider, m.sync_status, m.external_record_url, m.last_synced_at, m.last_error
         from crm_contact_mappings m join integrations i on i.id = m.integration_id where m.subscriber_id = ${id}`,
  ]);
  return { subscriber: s, newsletters, consent, signups, messages, tags, crm };
}

export const SubscriberUpdate = z.object({
  firstName: z.string().max(100).nullable().optional(),
  lastName: z.string().max(100).nullable().optional(),
  company: z.string().max(200).nullable().optional(),
  jobTitle: z.string().max(200).nullable().optional(),
});

export async function updateSubscriber(params: { workspaceId: string; userId: string; id: string; input: z.infer<typeof SubscriberUpdate> }) {
  const i = params.input;
  const [s] = await db()`
    update subscribers set
      first_name = case when ${i.firstName !== undefined} then ${i.firstName ?? null} else first_name end,
      last_name = case when ${i.lastName !== undefined} then ${i.lastName ?? null} else last_name end,
      company = case when ${i.company !== undefined} then ${i.company ?? null} else company end,
      job_title = case when ${i.jobTitle !== undefined} then ${i.jobTitle ?? null} else job_title end
    where id = ${params.id} and workspace_id = ${params.workspaceId} and deleted_at is null returning id`;
  if (!s) throw notFound("Subscriber");
  await enqueueSubscriberSync(db(), params.workspaceId, params.id, "updated");
  await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: "subscriber.updated", resourceType: "subscriber", resourceId: params.id });
}

/** Admin unsubscribe. Cannot be undone from the dashboard: only a new opt-in by the subscriber can. */
export async function adminUnsubscribe(params: { workspaceId: string; userId: string; id: string }) {
  const [s] = await db()<{ normalized_phone: string | null }[]>`select normalized_phone from subscribers where id = ${params.id} and workspace_id = ${params.workspaceId}`;
  if (!s) throw notFound("Subscriber");
  if (!s.normalized_phone) throw new AppError("conflict", "This contact has no phone number.");
  await suppressSms({ workspaceId: params.workspaceId, e164: s.normalized_phone, reason: "admin_unsubscribe", method: "admin_unsubscribe", actorId: params.userId });
  await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: "subscriber.unsubscribed", resourceType: "subscriber", resourceId: params.id });
}

/**
 * Erasure: removes personal data but keeps a hashed suppression so the
 * number can never be texted again unless the person opts in anew.
 * Consent evidence rows remain (they hold only hashes and the disclosure).
 */
export async function eraseSubscriber(params: { workspaceId: string; userId: string; id: string }) {
  const [s] = await db()<{ normalized_phone: string | null; normalized_email: string | null }[]>`
    select normalized_phone, normalized_email from subscribers where id = ${params.id} and workspace_id = ${params.workspaceId} and deleted_at is null`;
  if (!s) throw notFound("Subscriber");
  if (s.normalized_phone) {
    await suppressSms({ workspaceId: params.workspaceId, e164: s.normalized_phone, reason: "erasure", method: "erasure", actorId: params.userId });
  }
  await db().begin(async (tx) => {
    if (s.normalized_email) {
      await tx`
        insert into suppressions (workspace_id, channel, identifier_hash, messaging_program_scope, reason)
        values (${params.workspaceId}, 'email', ${identifierHash(params.workspaceId, "email", s.normalized_email)}, 'all', 'erasure')
        on conflict do nothing`;
    }
    await tx`
      update subscribers set email = null, normalized_email = null, phone = null, normalized_phone = null, first_name = null, last_name = null,
        company = null, job_title = null, website = null, custom_fields = '{}'::jsonb, crm_properties = '{}'::jsonb, deleted_at = now()
      where id = ${params.id}`;
    await tx`update messages set rendered_body = null where subscriber_id = ${params.id}`;
    await tx`update signup_events set source_url = null, referrer = null where subscriber_id = ${params.id}`;
    await tx`delete from subscriber_tags where subscriber_id = ${params.id}`;
    await tx`delete from crm_contact_mappings where subscriber_id = ${params.id}`;
  });
  await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: "subscriber.erased", resourceType: "subscriber", resourceId: params.id });
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

export function parseCsv(text: string, maxRows = 10_000): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
      if (rows.length > maxRows) throw new AppError("bad_request", `CSV files are limited to ${maxRows.toLocaleString()} rows.`);
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

/** Neutralize spreadsheet formula injection in exported cells. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const IMPORT_COLUMNS: Record<string, string> = {
  email: "email", "email address": "email", phone: "phone", mobile: "phone", "phone number": "phone", "mobile phone": "phone",
  "first name": "first_name", first_name: "first_name", firstname: "first_name", "last name": "last_name", last_name: "last_name", lastname: "last_name",
  company: "company", "company name": "company", title: "job_title", "job title": "job_title", job_title: "job_title",
};

export const ImportOptions = z.object({
  fileName: z.string().max(200),
  csv: z.string().max(5_000_000),
  tagName: z.string().max(60).optional(),
});

/**
 * Import contacts. Imported contacts are NEVER subscribed to SMS: imported
 * consent cannot be verified, so they can only receive texts after opting
 * in themselves (e.g. via a signup page or popup).
 */
export async function importContacts(params: { workspaceId: string; userId: string; input: z.infer<typeof ImportOptions> }) {
  const rows = parseCsv(params.input.csv);
  if (rows.length < 2) throw new AppError("bad_request", "The file needs a header row and at least one contact.");
  const header = rows[0]!.map((h) => IMPORT_COLUMNS[h.trim().toLowerCase()] ?? null);
  if (!header.includes("email") && !header.includes("phone")) throw new AppError("bad_request", "Include an email or phone column.");
  let created = 0;
  let updated = 0;
  let skipped = 0;
  const tagId = params.input.tagName
    ? (await db()<{ id: string }[]>`
        insert into tags (workspace_id, name) values (${params.workspaceId}, ${params.input.tagName})
        on conflict (workspace_id, name) do update set name = excluded.name returning id`)[0]!.id
    : null;
  for (const r of rows.slice(1)) {
    const rec: Record<string, string> = {};
    header.forEach((k, i) => {
      if (k && r[i]?.trim()) rec[k] = r[i]!.trim().slice(0, 254);
    });
    const email = rec.email ? normalizeEmail(rec.email) : null;
    const phone = rec.phone ? normalizePhone(rec.phone)?.e164 ?? null : null;
    if (!email && !phone) {
      skipped++;
      continue;
    }
    const [existing] = await db()<{ id: string }[]>`
      select id from subscribers where workspace_id = ${params.workspaceId} and deleted_at is null
        and (${email}::text is not null and normalized_email = ${email} or ${phone}::text is not null and normalized_phone = ${phone})
      limit 1`;
    let id: string;
    if (existing) {
      id = existing.id;
      await db()`
        update subscribers set first_name = coalesce(first_name, ${rec.first_name ?? null}), last_name = coalesce(last_name, ${rec.last_name ?? null}),
          company = coalesce(company, ${rec.company ?? null}), job_title = coalesce(job_title, ${rec.job_title ?? null})
        where id = ${id}`;
      updated++;
    } else {
      try {
        const [s] = await db()<{ id: string }[]>`
          insert into subscribers (workspace_id, email, normalized_email, phone, normalized_phone, phone_country, first_name, last_name, company, job_title, source)
          values (${params.workspaceId}, ${email}, ${email}, ${phone}, ${phone}, ${phone ? normalizePhone(phone)?.country ?? null : null},
                  ${rec.first_name ?? null}, ${rec.last_name ?? null}, ${rec.company ?? null}, ${rec.job_title ?? null}, 'import')
          returning id`;
        id = s!.id;
        created++;
      } catch {
        skipped++;
        continue;
      }
    }
    if (tagId) await db()`insert into subscriber_tags (subscriber_id, tag_id, workspace_id) values (${id}, ${tagId}, ${params.workspaceId}) on conflict do nothing`;
  }
  const [imp] = await db()<{ id: string }[]>`
    insert into contact_imports (workspace_id, file_name, row_count, created_count, updated_count, skipped_count, consent_attestation, created_by)
    values (${params.workspaceId}, ${params.input.fileName}, ${rows.length - 1}, ${created}, ${updated}, ${skipped},
            ${json({ smsEligible: false, note: "Imported contacts are not subscribed to SMS." })}, ${params.userId})
    returning id`;
  await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: "contacts.imported", resourceType: "contact_import", resourceId: imp!.id, metadata: { created, updated, skipped } });
  return { created, updated, skipped, total: rows.length - 1 };
}

export async function exportSubscribersCsv(params: { workspaceId: string; userId: string; filter: AudienceFilter }) {
  const sql = db();
  const rows = await sql`
    select s.normalized_email, s.normalized_phone, s.first_name, s.last_name, s.company, s.job_title, s.sms_subscription_status,
      s.source, s.first_utm_source, s.first_utm_campaign, s.created_at, s.sms_confirmed_at, s.last_clicked_at
    from subscribers s where ${filterSql(sql, params.workspaceId, FilterSchema.parse(params.filter))}
    order by s.created_at desc limit 50000`;
  const header = ["email", "phone", "first_name", "last_name", "company", "job_title", "sms_status", "source", "utm_source", "utm_campaign", "created_at", "sms_confirmed_at", "last_clicked_at"];
  const lines = [header.join(",")];
  for (const r of rows) lines.push(Object.values(r).map(csvCell).join(","));
  await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: "contacts.exported", resourceType: "subscriber", metadata: { count: rows.length } });
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Segments & tags
// ---------------------------------------------------------------------------

export async function listSegments(workspaceId: string) {
  return db()<{ id: string; name: string; description: string | null; filter_specification: AudienceFilter; created_at: Date }[]>`
    select id, name, description, filter_specification, created_at from segments where workspace_id = ${workspaceId} order by name`;
}

export async function saveSegment(params: { workspaceId: string; userId: string; id?: string; name: string; description?: string | null; filter: unknown }) {
  const f = FilterSchema.parse(params.filter);
  if (params.id) {
    const [s] = await db()`update segments set name = ${params.name}, description = ${params.description ?? null}, filter_specification = ${json(f)}
                           where id = ${params.id} and workspace_id = ${params.workspaceId} returning id`;
    if (!s) throw notFound("Segment");
    return params.id;
  }
  const [s] = await db()<{ id: string }[]>`
    insert into segments (workspace_id, name, description, filter_specification) values (${params.workspaceId}, ${params.name}, ${params.description ?? null}, ${json(f)}) returning id`;
  await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: "segment.created", resourceType: "segment", resourceId: s!.id });
  return s!.id;
}

export async function deleteSegment(workspaceId: string, id: string) {
  await db()`delete from segments where id = ${id} and workspace_id = ${workspaceId}`;
}

export async function listTags(workspaceId: string) {
  return db()<{ id: string; name: string; count: number }[]>`
    select t.id, t.name, (select count(*)::int from subscriber_tags st where st.tag_id = t.id) as count from tags t where t.workspace_id = ${workspaceId} order by t.name`;
}

export async function tagSubscriber(params: { workspaceId: string; subscriberId: string; name: string; remove?: boolean }) {
  const [s] = await db()`select 1 from subscribers where id = ${params.subscriberId} and workspace_id = ${params.workspaceId}`;
  if (!s) throw notFound("Subscriber");
  const [t] = await db()<{ id: string }[]>`
    insert into tags (workspace_id, name) values (${params.workspaceId}, ${params.name.trim().slice(0, 60)})
    on conflict (workspace_id, name) do update set name = excluded.name returning id`;
  if (params.remove) await db()`delete from subscriber_tags where subscriber_id = ${params.subscriberId} and tag_id = ${t!.id}`;
  else await db()`insert into subscriber_tags (subscriber_id, tag_id, workspace_id) values (${params.subscriberId}, ${t!.id}, ${params.workspaceId}) on conflict do nothing`;
}
