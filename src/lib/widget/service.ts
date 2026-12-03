import { db, json } from "@/lib/db";
import { AppError, notFound } from "@/lib/http/errors";
import { audit } from "@/lib/audit";
import { consentConfigFor } from "@/lib/workspace/service";
import { applyPolicy } from "./policy";
import { formatIssues, parseSpec, type WidgetSpec, type WidgetType } from "./schema";
import { entitlements } from "@/lib/billing/entitlements";

export interface WidgetRow {
  id: string;
  workspace_id: string;
  site_id: string | null;
  newsletter_id: string | null;
  kind: "popup" | "signup_page";
  name: string;
  type: WidgetType;
  status: "draft" | "published" | "paused" | "archived";
  draft_version_id: string | null;
  active_version_id: string | null;
  priority: number;
  starts_at: Date | null;
  ends_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface VersionRow {
  id: string;
  widget_id: string;
  version_number: number;
  specification_json: WidgetSpec;
  source: string;
  summary: string | null;
  created_at: Date;
  published_at: Date | null;
  created_by: string | null;
}

export async function getWidget(workspaceId: string, widgetId: string) {
  const [w] = await db()<WidgetRow[]>`select * from widgets where id = ${widgetId} and workspace_id = ${workspaceId}`;
  if (!w) throw notFound("Popup");
  return w;
}

export async function getVersion(workspaceId: string, versionId: string) {
  const [v] = await db()<VersionRow[]>`select * from widget_versions where id = ${versionId} and workspace_id = ${workspaceId}`;
  if (!v) throw notFound("Version");
  return v;
}

/**
 * Validate + apply consent policy. Throws a validation error with readable
 * issues. Returns the normalized spec that is safe to store and render.
 */
export async function normalizeSpec(workspaceId: string, newsletterId: string | null, input: unknown) {
  const parsed = parseSpec(input);
  if (!parsed.success) throw new AppError("validation_failed", `Invalid popup specification:\n${formatIssues(parsed.error)}`);
  const consent = await consentConfigFor(workspaceId, newsletterId);
  const { spec, report } = applyPolicy(parsed.data, consent);
  const reparsed = parseSpec(spec);
  if (!reparsed.success) throw new AppError("validation_failed", `Invalid popup specification:\n${formatIssues(reparsed.error)}`);
  return { spec: reparsed.data, policyChanges: report.changes };
}

export async function createWidget(params: {
  workspaceId: string;
  userId: string;
  name: string;
  kind?: "popup" | "signup_page";
  spec: unknown;
  siteId?: string | null;
  newsletterId?: string | null;
  source?: "ai" | "manual" | "template" | "seed";
  summary?: string;
}) {
  const [site] = params.siteId
    ? await db()<{ id: string }[]>`select id from sites where id = ${params.siteId} and workspace_id = ${params.workspaceId}`
    : await db()<{ id: string }[]>`select id from sites where workspace_id = ${params.workspaceId} order by created_at limit 1`;
  const [newsletter] = params.newsletterId
    ? await db()<{ id: string }[]>`select id from newsletters where id = ${params.newsletterId} and workspace_id = ${params.workspaceId}`
    : await db()<{ id: string }[]>`select id from newsletters where workspace_id = ${params.workspaceId} order by is_default desc, created_at limit 1`;
  const { spec } = await normalizeSpec(params.workspaceId, newsletter?.id ?? null, params.spec);
  return db().begin(async (tx) => {
    const [w] = await tx<WidgetRow[]>`
      insert into widgets (workspace_id, site_id, newsletter_id, kind, name, type, created_by)
      values (${params.workspaceId}, ${params.kind === "signup_page" ? null : (site?.id ?? null)}, ${newsletter?.id ?? null},
              ${params.kind ?? "popup"}, ${params.name.slice(0, 80)}, ${spec.type}, ${params.userId})
      returning *`;
    const [v] = await tx<{ id: string }[]>`
      insert into widget_versions (workspace_id, widget_id, version_number, schema_version, specification_json, source, summary, created_by)
      values (${params.workspaceId}, ${w!.id}, 1, ${spec.schemaVersion}, ${json(spec)}, ${params.source ?? "template"},
              ${params.summary ?? "Initial version"}, ${params.userId})
      returning id`;
    await tx`update widgets set draft_version_id = ${v!.id} where id = ${w!.id}`;
    await tx`insert into ai_conversations (workspace_id, widget_id) values (${params.workspaceId}, ${w!.id})`;
    return { ...w!, draft_version_id: v!.id };
  });
}

/** Save a new immutable version and make it the working draft. Never affects the live version. */
export async function saveVersion(params: {
  workspaceId: string;
  widgetId: string;
  userId: string | null;
  spec: unknown;
  source: "ai" | "manual" | "restore" | "template";
  summary?: string;
}) {
  const widget = await getWidget(params.workspaceId, params.widgetId);
  if (widget.status === "archived") throw new AppError("conflict", "Archived popups cannot be edited.");
  const { spec, policyChanges } = await normalizeSpec(params.workspaceId, widget.newsletter_id, params.spec);
  const version = await db().begin(async (tx) => {
    await tx`select id from widgets where id = ${widget.id} for update`;
    const [row] = await tx<{ next: number }[]>`
      select coalesce(max(version_number), 0) + 1 as next from widget_versions where widget_id = ${widget.id}`;
    const next = row!.next;
    const [v] = await tx<VersionRow[]>`
      insert into widget_versions (workspace_id, widget_id, version_number, schema_version, specification_json, source, summary, created_by)
      values (${params.workspaceId}, ${widget.id}, ${next}, ${spec.schemaVersion}, ${json(spec)}, ${params.source},
              ${params.summary?.slice(0, 500) ?? null}, ${params.userId})
      returning *`;
    await tx`update widgets set draft_version_id = ${v!.id}, type = ${spec.type} where id = ${widget.id}`;
    return v!;
  });
  return { version, policyChanges };
}

export async function listVersions(workspaceId: string, widgetId: string) {
  return db()<Omit<VersionRow, "specification_json">[]>`
    select id, widget_id, version_number, source, summary, created_at, published_at, created_by
    from widget_versions where widget_id = ${widgetId} and workspace_id = ${workspaceId}
    order by version_number desc limit 100`;
}

export async function publishWidget(params: { workspaceId: string; widgetId: string; userId: string; requestId?: string }) {
  const widget = await getWidget(params.workspaceId, params.widgetId);
  if (!widget.draft_version_id) throw new AppError("conflict", "Nothing to publish.");
  if (widget.status === "archived") throw new AppError("conflict", "Archived popups cannot be published.");
  const ent = await entitlements(params.workspaceId);
  if (!ent.canPublish) {
    throw new AppError("payment_required", "Start your trial or subscribe to publish popups to your live website. You can keep building and previewing in the meantime.");
  }
  if (widget.kind === "popup") {
    if (!widget.site_id) throw new AppError("conflict", "Add your website before publishing.");
    const [site] = await db()<{ verification_status: string }[]>`select verification_status from sites where id = ${widget.site_id}`;
    if (site?.verification_status !== "verified") {
      throw new AppError("conflict", "Install the snippet on your website (or verify your domain) before publishing.");
    }
  }
  // Re-validate the draft against the current schema and consent policy.
  const draft = await getVersion(params.workspaceId, widget.draft_version_id);
  await normalizeSpec(params.workspaceId, widget.newsletter_id, draft.specification_json);
  await db().begin(async (tx) => {
    await tx`
      update widget_versions set published_at = now(), published_by = ${params.userId}
      where id = ${draft.id} and published_at is null`;
    await tx`update widgets set active_version_id = ${draft.id}, status = 'published' where id = ${widget.id}`;
    if (widget.kind === "signup_page") await tx`update signup_pages set status = 'published' where widget_id = ${widget.id}`;
  });
  await audit({
    workspaceId: params.workspaceId,
    actorId: params.userId,
    action: "widget.published",
    resourceType: "widget",
    resourceId: widget.id,
    metadata: { versionId: draft.id, versionNumber: draft.version_number },
    requestId: params.requestId,
  });
  return { versionId: draft.id, versionNumber: draft.version_number };
}

export async function setWidgetStatus(params: { workspaceId: string; widgetId: string; userId: string; status: "paused" | "archived" | "published" }) {
  const widget = await getWidget(params.workspaceId, params.widgetId);
  if (params.status === "published") {
    if (!widget.active_version_id) throw new AppError("conflict", "This popup has never been published.");
    const ent = await entitlements(params.workspaceId);
    if (!ent.canPublish) throw new AppError("payment_required", "An active plan is required to resume live popups.");
  }
  await db()`update widgets set status = ${params.status} where id = ${widget.id}`;
  if (widget.kind === "signup_page") {
    await db()`update signup_pages set status = ${params.status} where widget_id = ${widget.id}`;
  }
  await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: `widget.${params.status}`, resourceType: "widget", resourceId: widget.id });
}

/** Make a previously published version live again. */
export async function rollbackWidget(params: { workspaceId: string; widgetId: string; versionId: string; userId: string }) {
  const widget = await getWidget(params.workspaceId, params.widgetId);
  const version = await getVersion(params.workspaceId, params.versionId);
  if (version.widget_id !== widget.id) throw notFound("Version");
  if (!version.published_at) throw new AppError("conflict", "Only previously published versions can be rolled back to. Restore it to the draft and publish instead.");
  await db()`update widgets set active_version_id = ${version.id}, status = 'published' where id = ${widget.id}`;
  await audit({
    workspaceId: params.workspaceId,
    actorId: params.userId,
    action: "widget.rolled_back",
    resourceType: "widget",
    resourceId: widget.id,
    metadata: { versionId: version.id, versionNumber: version.version_number },
  });
}

/** Copy an old version into a new draft version (history is never rewritten). */
export async function restoreVersion(params: { workspaceId: string; widgetId: string; versionId: string; userId: string }) {
  const version = await getVersion(params.workspaceId, params.versionId);
  if (version.widget_id !== params.widgetId) throw notFound("Version");
  return saveVersion({
    workspaceId: params.workspaceId,
    widgetId: params.widgetId,
    userId: params.userId,
    spec: version.specification_json,
    source: "restore",
    summary: `Restored version ${version.version_number}`,
  });
}

export async function updateWidgetMeta(params: {
  workspaceId: string;
  widgetId: string;
  name?: string;
  priority?: number;
  startsAt?: Date | null;
  endsAt?: Date | null;
  siteId?: string | null;
  newsletterId?: string | null;
}) {
  const w = await getWidget(params.workspaceId, params.widgetId);
  if (params.siteId) {
    const [s] = await db()`select 1 from sites where id = ${params.siteId} and workspace_id = ${params.workspaceId}`;
    if (!s) throw notFound("Site");
  }
  if (params.newsletterId) {
    const [n] = await db()`select 1 from newsletters where id = ${params.newsletterId} and workspace_id = ${params.workspaceId}`;
    if (!n) throw notFound("Newsletter");
  }
  await db()`
    update widgets set
      name = ${params.name?.slice(0, 80) ?? w.name},
      priority = ${params.priority ?? w.priority},
      starts_at = ${params.startsAt === undefined ? w.starts_at : params.startsAt},
      ends_at = ${params.endsAt === undefined ? w.ends_at : params.endsAt},
      site_id = ${params.siteId === undefined ? w.site_id : params.siteId},
      newsletter_id = ${params.newsletterId === undefined ? w.newsletter_id : params.newsletterId}
    where id = ${w.id}`;
}
