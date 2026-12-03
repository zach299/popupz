"use server";
import { act, ctx, type ActionResult } from "../act";
import { CampaignInput, cancelCampaign, estimateCampaign, getCampaign, reviewFlags, saveCampaign, scheduleCampaign, unscheduleCampaign, type CampaignEstimate, type ReviewFlag } from "@/lib/campaigns/service";
import { writeSms } from "@/lib/ai/sms-writer";
import { sendTestMessage } from "@/lib/sms/setup";
import { composeFinal } from "@/lib/campaigns/service";
import type { z } from "zod";

export async function saveCampaignAction(slug: string, id: string | null, input: z.input<typeof CampaignInput>): Promise<ActionResult<{ id: string }>> {
  return act(async () => {
    const c = await ctx(slug, "campaigns.draft");
    const row = await saveCampaign({ workspaceId: c.workspace.id, userId: c.user.id, id: id ?? undefined, input: CampaignInput.parse(input) });
    return { id: row.id };
  });
}

export async function estimateAction(slug: string, id: string): Promise<ActionResult<{ estimate: CampaignEstimate; flags: ReviewFlag[] }>> {
  return act(async () => {
    const c = await ctx(slug, "campaigns.draft");
    const camp = await getCampaign(c.workspace.id, id);
    const estimate = await estimateCampaign(c.workspace.id, camp);
    return { estimate, flags: reviewFlags(camp.message_body, estimate.breakdown.eligible) };
  });
}

export async function scheduleAction(slug: string, id: string, sendAt: string | null, confirmedRecipients: number): Promise<ActionResult<{ sendAt: string }>> {
  return act(async () => {
    const c = await ctx(slug, "campaigns.send");
    const r = await scheduleCampaign({ workspaceId: c.workspace.id, userId: c.user.id, campaignId: id, sendAt: sendAt ? new Date(sendAt) : null, confirmedRecipients });
    return { sendAt: r.sendAt.toISOString() };
  });
}

export async function cancelAction(slug: string, id: string): Promise<ActionResult> {
  return act(async () => {
    const c = await ctx(slug, "campaigns.send");
    await cancelCampaign({ workspaceId: c.workspace.id, userId: c.user.id, campaignId: id });
    return null;
  });
}

export async function unscheduleAction(slug: string, id: string): Promise<ActionResult> {
  return act(async () => {
    const c = await ctx(slug, "campaigns.send");
    await unscheduleCampaign({ workspaceId: c.workspace.id, userId: c.user.id, campaignId: id });
    return null;
  });
}

export async function writeSmsAction(slug: string, input: { instruction: string; draft?: string; context?: string }): Promise<ActionResult<{ variants: string[] }>> {
  return act(async () => {
    const c = await ctx(slug, "campaigns.draft");
    return { variants: await writeSms({ workspaceId: c.workspace.id, userId: c.user.id, ...input }) };
  });
}

export async function sendTestAction(slug: string, body: string, phones: string[]): Promise<ActionResult<{ sent: number }>> {
  return act(async () => {
    const c = await ctx(slug, "campaigns.draft");
    const rendered = composeFinal(body, { senderName: c.workspace.name, ctx: { first_name: "Alex", company: "Acme", company_name: c.workspace.name } });
    return sendTestMessage({ workspaceId: c.workspace.id, userId: c.user.id, body: rendered, phones });
  });
}
