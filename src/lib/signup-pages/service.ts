import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { AppError, notFound } from "@/lib/http/errors";
import { slugify } from "@/lib/ids";

export function signupPageUrl(workspaceSlug: string, pageSlug: string) {
  return new URL(`/p/${workspaceSlug}/${pageSlug}`, env().SIGNUP_PAGE_BASE_URL ?? env().APP_URL).toString();
}

export async function createSignupPageRow(workspaceId: string, widgetId: string, name: string) {
  let slug = slugify(name, 40) || "join";
  for (let i = 2; ; i++) {
    const [exists] = await db()`select 1 from signup_pages where workspace_id = ${workspaceId} and slug = ${slug}`;
    if (!exists) break;
    slug = `${slugify(name, 36) || "join"}-${i}`;
  }
  await db()`insert into signup_pages (workspace_id, widget_id, slug) values (${workspaceId}, ${widgetId}, ${slug})`;
  return slug;
}

export async function updateSignupPageSlug(workspaceId: string, widgetId: string, rawSlug: string) {
  const slug = slugify(rawSlug, 60);
  if (!slug) throw new AppError("validation_failed", "Use letters, numbers and dashes.");
  const [taken] = await db()`select 1 from signup_pages where workspace_id = ${workspaceId} and slug = ${slug} and widget_id <> ${widgetId}`;
  if (taken) throw new AppError("conflict", "That address is already used by another page.");
  const [r] = await db()`update signup_pages set slug = ${slug} where widget_id = ${widgetId} and workspace_id = ${workspaceId} returning id`;
  if (!r) throw notFound("Signup page");
  return slug;
}

export async function listSignupPages(workspaceId: string) {
  return db()<{ widget_id: string; name: string; slug: string; status: string; updated_at: Date; subscribers: number; views: number }[]>`
    select w.id as widget_id, w.name, p.slug, w.status, w.updated_at,
      (select count(distinct e.subscriber_id)::int from signup_events e where e.signup_page_id = p.id and e.sms_consent_captured) as subscribers,
      (select count(*)::int from widget_events e where e.widget_id = w.id and e.event_type = 'impression') as views
    from signup_pages p join widgets w on w.id = p.widget_id
    where p.workspace_id = ${workspaceId} and w.status <> 'archived' order by w.updated_at desc`;
}

/** Public: resolve a published hosted page. */
export async function publicSignupPage(workspaceSlug: string, pageSlug: string) {
  const [row] = await db()<{ widget_id: string; version_id: string; spec: import("@/lib/widget/schema").WidgetSpec; workspace_name: string; workspace_id: string; logo_url: string | null; can: boolean }[]>`
    select w.id as widget_id, v.id as version_id, v.specification_json as spec, ws.name as workspace_name, ws.id as workspace_id, ws.logo_url, true as can
    from signup_pages p
    join workspaces ws on ws.id = p.workspace_id and ws.slug = ${workspaceSlug}
    join widgets w on w.id = p.widget_id and w.status = 'published'
    join widget_versions v on v.id = w.active_version_id and v.published_at is not null
    where p.slug = ${pageSlug}`;
  return row ?? null;
}

/** Record a view/form-start on a hosted page. Only published signup pages are accepted. */
export async function recordPageEvent(e: { widgetId: string; versionId: string; type: "impression" | "form_start"; key: string }) {
  const [w] = await db()<{ workspace_id: string }[]>`
    select workspace_id from widgets where id = ${e.widgetId} and kind = 'signup_page' and status = 'published' and active_version_id = ${e.versionId}`;
  if (!w) return false;
  await db()`
    insert into widget_events (workspace_id, widget_id, widget_version_id, event_type, deduplication_key)
    values (${w.workspace_id}, ${e.widgetId}, ${e.versionId}, ${e.type}, ${`${e.type}:${e.key}`})
    on conflict (workspace_id, deduplication_key) do nothing`;
  return true;
}
