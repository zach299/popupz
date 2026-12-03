import { z } from "zod";
import { db } from "@/lib/db";
import { entitlements } from "@/lib/billing/entitlements";
import { recordSdkSeen } from "@/lib/sites/service";
import type { WidgetSpec } from "@/lib/widget/schema";

export interface ManifestWidget {
  id: string;
  versionId: string;
  priority: number;
  publishedAt: string;
  spec: WidgetSpec;
}

function hostMatches(host: string, domain: string, allowSubdomains: boolean) {
  const h = host.toLowerCase().replace(/^www\./, "");
  return h === domain || (allowSubdomains && h.endsWith(`.${domain}`));
}

/** Published popups for a site. Public, cacheable, contains no secrets or PII. */
export async function siteManifest(publicSiteId: string, pageUrl: string | null) {
  if (!/^site_[A-Za-z0-9]{8,32}$/.test(publicSiteId)) return null;
  const [site] = await db()<{ id: string; workspace_id: string; domain: string; allow_subdomains: boolean; verification_status: string }[]>`
    select id, workspace_id, domain, allow_subdomains, verification_status from sites where public_site_id = ${publicSiteId}`;
  if (!site) return null;
  let pageHost: string | null = null;
  try {
    pageHost = pageUrl ? new URL(pageUrl).hostname : null;
  } catch {
    pageHost = null;
  }
  if (pageHost && hostMatches(pageHost, site.domain, site.allow_subdomains)) await recordSdkSeen(site.id, pageUrl);
  const ent = await entitlements(site.workspace_id);
  if (!ent.canPublish || site.verification_status !== "verified") return { siteId: publicSiteId, widgets: [] as ManifestWidget[] };
  const rows = await db()<{ id: string; version_id: string; priority: number; published_at: Date; spec: WidgetSpec }[]>`
    select w.id, v.id as version_id, w.priority, v.published_at, v.specification_json as spec
    from widgets w join widget_versions v on v.id = w.active_version_id and v.published_at is not null
    where w.site_id = ${site.id} and w.kind = 'popup' and w.status = 'published'
      and (w.starts_at is null or w.starts_at <= now()) and (w.ends_at is null or w.ends_at > now())
    order by w.priority, v.published_at desc
    limit 20`;
  return { siteId: publicSiteId, widgets: rows.map((r) => ({ id: r.id, versionId: r.version_id, priority: r.priority, publishedAt: r.published_at.toISOString(), spec: r.spec })) };
}

export const EventsSchema = z.object({
  siteId: z.string().max(40),
  events: z
    .array(
      z.object({
        widgetId: z.string().uuid(),
        versionId: z.string().uuid().optional(),
        type: z.enum(["impression", "dismiss", "form_start", "step_view"]),
        key: z.string().regex(/^[A-Za-z0-9_:-]{8,100}$/),
        sessionId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).nullable().optional(),
        device: z.enum(["desktop", "mobile", "tablet"]).optional(),
      }),
    )
    .max(20),
});

/** Record aggregate widget events. Deduplicated by client key; session ids only when the site permits storage. */
export async function recordEvents(input: z.infer<typeof EventsSchema>) {
  if (!input.events.length) return 0;
  const [site] = await db()<{ id: string; workspace_id: string }[]>`select id, workspace_id from sites where public_site_id = ${input.siteId}`;
  if (!site) return 0;
  const ids = [...new Set(input.events.map((e) => e.widgetId))];
  const valid = new Set((await db()<{ id: string }[]>`select id from widgets where id = any(${ids}) and site_id = ${site.id} and status = 'published'`).map((r) => r.id));
  let n = 0;
  for (const e of input.events) {
    if (!valid.has(e.widgetId)) continue;
    const r = await db()`
      insert into widget_events (workspace_id, widget_id, widget_version_id, event_type, deduplication_key, permitted_session_identifier, device)
      values (${site.workspace_id}, ${e.widgetId}, ${e.versionId ?? null}, ${e.type}, ${`${e.type}:${e.key}`}, ${e.sessionId ?? null}, ${e.device ?? null})
      on conflict (workspace_id, deduplication_key) do nothing returning id`;
    n += r.length;
  }
  return n;
}
