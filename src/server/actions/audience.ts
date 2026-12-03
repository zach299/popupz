"use server";
import { act, ctx, type ActionResult } from "../act";
import { adminUnsubscribe, deleteSegment, eraseSubscriber, importContacts, ImportOptions, saveSegment, SubscriberUpdate, tagSubscriber, updateSubscriber } from "@/lib/audience/service";
import { countMatching, FilterSchema } from "@/lib/audience/filters";
import type { z } from "zod";

export async function updateSubscriberAction(slug: string, id: string, input: z.infer<typeof SubscriberUpdate>): Promise<ActionResult> {
  return act(async () => {
    const c = await ctx(slug, "audience.manage");
    await updateSubscriber({ workspaceId: c.workspace.id, userId: c.user.id, id, input: SubscriberUpdate.parse(input) });
    return null;
  });
}

export async function unsubscribeAction(slug: string, id: string): Promise<ActionResult> {
  return act(async () => {
    const c = await ctx(slug, "audience.manage");
    await adminUnsubscribe({ workspaceId: c.workspace.id, userId: c.user.id, id });
    return null;
  });
}

export async function eraseAction(slug: string, id: string): Promise<ActionResult> {
  return act(async () => {
    const c = await ctx(slug, "audience.delete");
    await eraseSubscriber({ workspaceId: c.workspace.id, userId: c.user.id, id });
    return null;
  });
}

export async function tagAction(slug: string, id: string, name: string, remove = false): Promise<ActionResult> {
  return act(async () => {
    const c = await ctx(slug, "audience.manage");
    await tagSubscriber({ workspaceId: c.workspace.id, subscriberId: id, name, remove });
    return null;
  });
}

export async function importAction(slug: string, input: z.infer<typeof ImportOptions>): Promise<ActionResult<{ created: number; updated: number; skipped: number; total: number }>> {
  return act(async () => {
    const c = await ctx(slug, "audience.manage");
    return importContacts({ workspaceId: c.workspace.id, userId: c.user.id, input: ImportOptions.parse(input) });
  });
}

export async function saveSegmentAction(slug: string, input: { id?: string; name: string; description?: string; filter: unknown }): Promise<ActionResult<{ id: string }>> {
  return act(async () => {
    const c = await ctx(slug, "audience.manage");
    return { id: await saveSegment({ workspaceId: c.workspace.id, userId: c.user.id, ...input }) };
  });
}

export async function deleteSegmentAction(slug: string, id: string): Promise<ActionResult> {
  return act(async () => {
    const c = await ctx(slug, "audience.manage");
    await deleteSegment(c.workspace.id, id);
    return null;
  });
}

export async function countAction(slug: string, filter: unknown): Promise<ActionResult<{ count: number }>> {
  return act(async () => {
    const c = await ctx(slug);
    return { count: await countMatching(c.workspace.id, FilterSchema.parse(filter)) };
  });
}
