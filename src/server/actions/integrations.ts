"use server";
import { act, ctx, type ActionResult } from "../act";
import { connectHubSpot, connectMockCrm, disconnectIntegration, resyncIntegration } from "@/lib/crm/service";
import { createWebhookEndpoint, deleteWebhookEndpoint } from "@/lib/webhooks/service";
import { env } from "@/lib/env";
import { AppError } from "@/lib/http/errors";

export async function connectHubSpotAction(slug: string, token: string): Promise<ActionResult> {
  return act(async () => {
    const c = await ctx(slug, "integrations.manage");
    await connectHubSpot({ workspaceId: c.workspace.id, userId: c.user.id, accessToken: token });
    return null;
  });
}

export async function connectMockCrmAction(slug: string): Promise<ActionResult> {
  return act(async () => {
    const c = await ctx(slug, "integrations.manage");
    if (!env().SIGNAL_MOCK_MODE) throw new AppError("forbidden", "The demo CRM is only available in mock mode.");
    await connectMockCrm({ workspaceId: c.workspace.id, userId: c.user.id });
    return null;
  });
}

export async function disconnectAction(slug: string, integrationId: string): Promise<ActionResult> {
  return act(async () => {
    const c = await ctx(slug, "integrations.manage");
    await disconnectIntegration({ workspaceId: c.workspace.id, userId: c.user.id, integrationId });
    return null;
  });
}

export async function resyncAction(slug: string, integrationId: string): Promise<ActionResult<{ queued: number }>> {
  return act(async () => {
    const c = await ctx(slug, "integrations.manage");
    return { queued: await resyncIntegration({ workspaceId: c.workspace.id, userId: c.user.id, integrationId }) };
  });
}

export async function createWebhookAction(slug: string, input: { url: string; events: string[]; description?: string }): Promise<ActionResult<{ id: string; secret: string }>> {
  return act(async () => {
    const c = await ctx(slug, "integrations.manage");
    return createWebhookEndpoint({ workspaceId: c.workspace.id, userId: c.user.id, ...input });
  });
}

export async function deleteWebhookAction(slug: string, id: string): Promise<ActionResult> {
  return act(async () => {
    const c = await ctx(slug, "integrations.manage");
    await deleteWebhookEndpoint({ workspaceId: c.workspace.id, userId: c.user.id, id });
    return null;
  });
}
