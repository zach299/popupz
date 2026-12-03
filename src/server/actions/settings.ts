"use server";
import type { z } from "zod";
import { act, ctx, type ActionResult } from "../act";
import { completeOnboarding, inviteMember, NewsletterInput, revokeInvite, saveNewsletter, updateMember, updateWorkspaceSettings, WorkspaceSettingsInput } from "@/lib/workspace/settings";
import { discoverBrand, saveBrandProfile } from "@/lib/brand/discovery";
import type { BrandProfile } from "@/lib/brand/profile";
import { addSite, verifySite } from "@/lib/sites/service";
import { confirmTestRecipient, connectMockSender, connectTwilio, refreshSenderStatus, removeTestRecipient, startTestRecipientVerification, TwilioConnectInput } from "@/lib/sms/setup";
import { createCheckout, createPortal } from "@/lib/billing/stripe";

export async function updateWorkspaceAction(slug: string, input: z.input<typeof WorkspaceSettingsInput>): Promise<ActionResult> {
  return act(async () => {
    const c = await ctx(slug, "workspace.manage");
    await updateWorkspaceSettings({ workspaceId: c.workspace.id, userId: c.user.id, input: WorkspaceSettingsInput.parse(input) });
    return null;
  });
}

export async function completeOnboardingAction(slug: string): Promise<ActionResult> {
  return act(async () => {
    const c = await ctx(slug);
    await completeOnboarding(c.workspace.id);
    return null;
  });
}

export async function saveNewsletterAction(slug: string, id: string | null, input: z.input<typeof NewsletterInput>): Promise<ActionResult<{ id: string }>> {
  return act(async () => {
    const c = await ctx(slug, "workspace.manage");
    return { id: await saveNewsletter({ workspaceId: c.workspace.id, userId: c.user.id, id: id ?? undefined, input: NewsletterInput.parse(input) }) };
  });
}

export async function discoverBrandAction(slug: string, url: string): Promise<ActionResult<{ profile: BrandProfile; signals: { title: string | null; colors: string[]; fonts: string[]; logoCandidates: string[] } }>> {
  return act(async () => {
    const c = await ctx(slug, "workspace.manage");
    return discoverBrand({ workspaceId: c.workspace.id, userId: c.user.id, url });
  });
}

export async function saveBrandAction(slug: string, profile: unknown): Promise<ActionResult> {
  return act(async () => {
    const c = await ctx(slug, "workspace.manage");
    await saveBrandProfile(c.workspace.id, profile);
    return null;
  });
}

export async function addSiteAction(slug: string, url: string): Promise<ActionResult<{ id: string }>> {
  return act(async () => {
    const c = await ctx(slug, "workspace.manage");
    const s = await addSite({ workspaceId: c.workspace.id, userId: c.user.id, url });
    return { id: s.id };
  });
}

export async function verifySiteAction(slug: string, siteId: string, method: "snippet" | "dns"): Promise<ActionResult<{ verified: boolean; message: string }>> {
  return act(async () => {
    const c = await ctx(slug, "workspace.manage");
    return verifySite({ workspaceId: c.workspace.id, userId: c.user.id, siteId, method });
  });
}

export async function connectTwilioAction(slug: string, input: z.input<typeof TwilioConnectInput>): Promise<ActionResult<{ registration: string }>> {
  return act(async () => {
    const c = await ctx(slug, "senders.manage");
    const r = await connectTwilio({ workspaceId: c.workspace.id, userId: c.user.id, input: TwilioConnectInput.parse(input) });
    return { registration: r.registration };
  });
}

export async function connectMockSenderAction(slug: string): Promise<ActionResult> {
  return act(async () => {
    const c = await ctx(slug, "senders.manage");
    await connectMockSender({ workspaceId: c.workspace.id, userId: c.user.id, businessName: c.workspace.name });
    return null;
  });
}

export async function refreshSenderAction(slug: string, senderId: string): Promise<ActionResult<{ status: string }>> {
  return act(async () => {
    const c = await ctx(slug, "senders.manage");
    const s = await refreshSenderStatus({ workspaceId: c.workspace.id, userId: c.user.id, senderId });
    return { status: s.registration_status };
  });
}

export async function startTestPhoneAction(slug: string, phone: string): Promise<ActionResult<{ mockCode: string | null }>> {
  return act(async () => {
    const c = await ctx(slug, "campaigns.draft");
    return startTestRecipientVerification({ workspaceId: c.workspace.id, userId: c.user.id, phone });
  });
}

export async function confirmTestPhoneAction(slug: string, phone: string, code: string): Promise<ActionResult> {
  return act(async () => {
    const c = await ctx(slug, "campaigns.draft");
    await confirmTestRecipient({ workspaceId: c.workspace.id, userId: c.user.id, phone, code });
    return null;
  });
}

export async function removeTestPhoneAction(slug: string, phone: string): Promise<ActionResult> {
  return act(async () => {
    const c = await ctx(slug, "campaigns.draft");
    await removeTestRecipient(c.workspace.id, phone);
    return null;
  });
}

export async function inviteAction(slug: string, email: string, role: "admin" | "member"): Promise<ActionResult<{ url: string }>> {
  return act(async () => {
    const c = await ctx(slug, "members.manage");
    return inviteMember({ workspaceId: c.workspace.id, userId: c.user.id, email, role });
  });
}

export async function updateMemberAction(slug: string, memberId: string, input: { role?: "admin" | "member"; canSend?: boolean; remove?: boolean }): Promise<ActionResult> {
  return act(async () => {
    const c = await ctx(slug, "members.manage");
    await updateMember({ workspaceId: c.workspace.id, userId: c.user.id, memberId, ...input });
    return null;
  });
}

export async function revokeInviteAction(slug: string, inviteId: string): Promise<ActionResult> {
  return act(async () => {
    const c = await ctx(slug, "members.manage");
    await revokeInvite(c.workspace.id, inviteId);
    return null;
  });
}

export async function checkoutAction(slug: string): Promise<ActionResult<{ url: string; mock: boolean }>> {
  return act(async () => {
    const c = await ctx(slug, "billing.manage");
    return createCheckout({ workspaceId: c.workspace.id, workspaceSlug: c.workspace.slug, userId: c.user.id, email: c.user.email });
  });
}

export async function portalAction(slug: string): Promise<ActionResult<{ url: string }>> {
  return act(async () => {
    const c = await ctx(slug, "billing.manage");
    return createPortal({ workspaceId: c.workspace.id, workspaceSlug: c.workspace.slug });
  });
}
