"use server";
import { z } from "zod";
import { db } from "@/lib/db";
import { act, ctx, type ActionResult } from "../act";
import { createWidget, getWidget, publishWidget, restoreVersion, rollbackWidget, saveVersion, setWidgetStatus, updateWidgetMeta } from "@/lib/widget/service";
import { buildTemplate, type TemplateKey, TEMPLATE_LABELS } from "@/lib/widget/templates";
import { brandInput, profileFromRow, type BrandProfileRow } from "@/lib/brand/profile";
import { createSignupPageRow, updateSignupPageSlug } from "@/lib/signup-pages/service";
import { AppError } from "@/lib/http/errors";

async function brandFor(workspaceId: string, name: string) {
  const [row] = await db()<BrandProfileRow[]>`select * from brand_profiles where workspace_id = ${workspaceId}`;
  return brandInput(name, profileFromRow(row));
}

export async function createFromTemplateAction(slug: string, input: { template: string; kind?: "popup" | "signup_page"; newsletterId?: string | null; name?: string }): Promise<ActionResult<{ id: string }>> {
  return act(async () => {
    const c = await ctx(slug, "widgets.edit");
    if (!(input.template in TEMPLATE_LABELS)) throw new AppError("validation_failed", "Unknown template.");
    const brand = await brandFor(c.workspace.id, c.workspace.name);
    const kind = input.kind ?? (input.template === "signup_page" ? "signup_page" : "popup");
    const spec = buildTemplate(kind === "signup_page" ? "signup_page" : (input.template as TemplateKey), brand);
    const name = input.name?.trim() || (kind === "signup_page" ? "Signup page" : TEMPLATE_LABELS[input.template as TemplateKey]);
    const w = await createWidget({ workspaceId: c.workspace.id, userId: c.user.id, name, kind, spec, newsletterId: input.newsletterId ?? null, source: "template" });
    if (kind === "signup_page") await createSignupPageRow(c.workspace.id, w.id, name);
    return { id: w.id };
  });
}

export async function saveSpecAction(slug: string, widgetId: string, spec: unknown, summary?: string): Promise<ActionResult<{ versionId: string; versionNumber: number; policyChanges: string[] }>> {
  return act(async () => {
    const c = await ctx(slug, "widgets.edit");
    const r = await saveVersion({ workspaceId: c.workspace.id, widgetId, userId: c.user.id, spec, source: "manual", summary: summary?.slice(0, 200) ?? "Manual edit" });
    return { versionId: r.version.id, versionNumber: r.version.version_number, policyChanges: r.policyChanges };
  });
}

export async function publishAction(slug: string, widgetId: string): Promise<ActionResult<{ versionNumber: number }>> {
  return act(async () => {
    const c = await ctx(slug, "widgets.publish");
    const r = await publishWidget({ workspaceId: c.workspace.id, widgetId, userId: c.user.id });
    return { versionNumber: r.versionNumber };
  });
}

export async function rollbackAction(slug: string, widgetId: string, versionId: string): Promise<ActionResult> {
  return act(async () => {
    const c = await ctx(slug, "widgets.publish");
    await rollbackWidget({ workspaceId: c.workspace.id, widgetId, versionId, userId: c.user.id });
    return null;
  });
}

export async function restoreAction(slug: string, widgetId: string, versionId: string): Promise<ActionResult> {
  return act(async () => {
    const c = await ctx(slug, "widgets.edit");
    await restoreVersion({ workspaceId: c.workspace.id, widgetId, versionId, userId: c.user.id });
    return null;
  });
}

export async function setStatusAction(slug: string, widgetId: string, status: "paused" | "archived" | "published"): Promise<ActionResult> {
  return act(async () => {
    const c = await ctx(slug, "widgets.publish");
    await setWidgetStatus({ workspaceId: c.workspace.id, widgetId, userId: c.user.id, status });
    return null;
  });
}

const Meta = z.object({
  name: z.string().min(1).max(80).optional(),
  priority: z.number().int().min(1).max(1000).optional(),
  startsAt: z.string().datetime({ offset: true }).nullable().optional(),
  endsAt: z.string().datetime({ offset: true }).nullable().optional(),
  newsletterId: z.string().uuid().optional(),
  pageSlug: z.string().max(60).optional(),
});

export async function updateMetaAction(slug: string, widgetId: string, input: z.infer<typeof Meta>): Promise<ActionResult<{ pageSlug?: string }>> {
  return act(async () => {
    const c = await ctx(slug, "widgets.edit");
    const i = Meta.parse(input);
    await updateWidgetMeta({
      workspaceId: c.workspace.id,
      widgetId,
      name: i.name,
      priority: i.priority,
      startsAt: i.startsAt === undefined ? undefined : i.startsAt ? new Date(i.startsAt) : null,
      endsAt: i.endsAt === undefined ? undefined : i.endsAt ? new Date(i.endsAt) : null,
      newsletterId: i.newsletterId,
    });
    let pageSlug: string | undefined;
    if (i.pageSlug !== undefined) {
      const w = await getWidget(c.workspace.id, widgetId);
      if (w.kind === "signup_page") pageSlug = await updateSignupPageSlug(c.workspace.id, widgetId, i.pageSlug);
    }
    return { pageSlug };
  });
}
