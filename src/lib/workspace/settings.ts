import { z } from "zod";
import { db, json } from "@/lib/db";
import { env } from "@/lib/env";
import { AppError, notFound } from "@/lib/http/errors";
import { audit } from "@/lib/audit";
import { randomToken, sha256 } from "@/lib/crypto";
import { slugify } from "@/lib/ids";
import { PLANS } from "@/lib/billing/plans";
import { entitlements } from "@/lib/billing/entitlements";

// ---------------------------------------------------------------------------
// Workspace settings
// ---------------------------------------------------------------------------

export const WorkspaceSettingsInput = z.object({
  name: z.string().min(1).max(120),
  timezone: z.string().min(1).max(64),
  privacyUrl: z.string().url().startsWith("https://", "Use an https:// URL").nullable().or(z.literal("").transform(() => null)),
  termsUrl: z.string().url().startsWith("https://", "Use an https:// URL").nullable().or(z.literal("").transform(() => null)),
  quietStart: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  quietEnd: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
});

export async function updateWorkspaceSettings(params: { workspaceId: string; userId: string; input: z.infer<typeof WorkspaceSettingsInput> }) {
  const i = params.input;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: i.timezone });
  } catch {
    throw new AppError("validation_failed", "Unknown timezone.");
  }
  if (i.quietStart >= i.quietEnd) throw new AppError("validation_failed", "The sending window must start before it ends.");
  await db()`
    update workspaces set name = ${i.name}, timezone = ${i.timezone},
      settings = settings || ${json({ privacyUrl: i.privacyUrl, termsUrl: i.termsUrl, quietHours: { allowedStart: i.quietStart, allowedEnd: i.quietEnd } })}
    where id = ${params.workspaceId}`;
  await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: "workspace.settings_updated", resourceType: "workspace", resourceId: params.workspaceId });
}

export async function completeOnboarding(workspaceId: string) {
  await db()`update workspaces set onboarding_completed_at = coalesce(onboarding_completed_at, now()) where id = ${workspaceId}`;
}

// ---------------------------------------------------------------------------
// Newsletters
// ---------------------------------------------------------------------------

export const NewsletterInput = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(300).nullable().optional(),
  frequencyLabel: z.string().min(3).max(60),
  doubleOptIn: z.boolean(),
  confirmationMessage: z.string().max(320).nullable().optional(),
  welcomeMessage: z.string().max(480).nullable().optional(),
});

export async function listNewsletters(workspaceId: string) {
  return db()<{ id: string; name: string; slug: string; description: string | null; frequency_label: string; double_opt_in: boolean; is_default: boolean; status: string; welcome_message: string | null; confirmation_message: string | null; subscribed: number; pending: number }[]>`
    select n.id, n.name, n.slug, n.description, n.frequency_label, n.double_opt_in, n.is_default, n.status, n.welcome_message, n.confirmation_message,
      (select count(*)::int from newsletter_subscriptions s where s.newsletter_id = n.id and s.status = 'subscribed') as subscribed,
      (select count(*)::int from newsletter_subscriptions s where s.newsletter_id = n.id and s.status = 'pending') as pending
    from newsletters n where n.workspace_id = ${workspaceId} and n.status = 'active' order by n.is_default desc, n.created_at`;
}

export async function saveNewsletter(params: { workspaceId: string; userId: string; id?: string; input: z.infer<typeof NewsletterInput> }) {
  const i = NewsletterInput.parse(params.input);
  if (i.confirmationMessage && !/\by\b/i.test(i.confirmationMessage)) throw new AppError("validation_failed", "The confirmation message must ask subscribers to reply Y.");
  if (params.id) {
    const [n] = await db()`
      update newsletters set name = ${i.name}, description = ${i.description ?? null}, frequency_label = ${i.frequencyLabel}, double_opt_in = ${i.doubleOptIn},
        confirmation_message = ${i.confirmationMessage ?? null}, welcome_message = ${i.welcomeMessage ?? null}
      where id = ${params.id} and workspace_id = ${params.workspaceId} returning id`;
    if (!n) throw notFound("Newsletter");
    await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: "newsletter.updated", resourceType: "newsletter", resourceId: params.id });
    return params.id;
  }
  const ent = await entitlements(params.workspaceId);
  const [c] = await db()<{ n: number }[]>`select count(*)::int as n from newsletters where workspace_id = ${params.workspaceId} and status = 'active'`;
  if ((c?.n ?? 0) >= PLANS[ent.plan].maxNewsletters) throw new AppError("payment_required", `Your plan includes ${PLANS[ent.plan].maxNewsletters} newsletter${PLANS[ent.plan].maxNewsletters === 1 ? "" : "s"}.`);
  let slug = slugify(i.name, 40) || "newsletter";
  const [exists] = await db()`select 1 from newsletters where workspace_id = ${params.workspaceId} and slug = ${slug}`;
  if (exists) slug = `${slug}-${randomToken(3).toLowerCase().replace(/[^a-z0-9]/g, "x")}`;
  const [n] = await db()<{ id: string }[]>`
    insert into newsletters (workspace_id, name, slug, description, frequency_label, double_opt_in, confirmation_message, welcome_message)
    values (${params.workspaceId}, ${i.name}, ${slug}, ${i.description ?? null}, ${i.frequencyLabel}, ${i.doubleOptIn}, ${i.confirmationMessage ?? null}, ${i.welcomeMessage ?? null})
    returning id`;
  await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: "newsletter.created", resourceType: "newsletter", resourceId: n!.id });
  return n!.id;
}

// ---------------------------------------------------------------------------
// Team
// ---------------------------------------------------------------------------

export async function listMembers(workspaceId: string) {
  const members = await db()<{ user_id: string; email: string; name: string | null; role: string; can_send_campaigns: boolean; created_at: Date }[]>`
    select m.user_id, u.email, u.name, m.role, m.can_send_campaigns, m.created_at from workspace_members m join users u on u.id = m.user_id
    where m.workspace_id = ${workspaceId} order by m.created_at`;
  const invites = await db()<{ id: string; email: string; role: string; expires_at: Date; created_at: Date }[]>`
    select id, email, role, expires_at, created_at from workspace_invitations where workspace_id = ${workspaceId} and accepted_at is null and expires_at > now() order by created_at desc`;
  return { members, invites };
}

/** Create an invite link. No email provider is configured by default, so the link is returned to share manually. */
export async function inviteMember(params: { workspaceId: string; userId: string; email: string; role: "admin" | "member" }) {
  const email = params.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AppError("validation_failed", "Enter a valid email.");
  const ent = await entitlements(params.workspaceId);
  const { members, invites } = await listMembers(params.workspaceId);
  if (members.length + invites.length >= PLANS[ent.plan].maxSeats) throw new AppError("payment_required", `Your plan includes ${PLANS[ent.plan].maxSeats} seats.`);
  const token = randomToken(24);
  await db()`
    insert into workspace_invitations (workspace_id, email, role, token_hash, invited_by, expires_at)
    values (${params.workspaceId}, ${email}, ${params.role}, ${sha256(token)}, ${params.userId}, ${new Date(Date.now() + 7 * 864e5)})`;
  await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: "member.invited", resourceType: "workspace", resourceId: params.workspaceId, metadata: { role: params.role } });
  return { url: new URL(`/invite/${token}`, env().APP_URL).toString() };
}

export async function acceptInvite(params: { token: string; userId: string; email: string }) {
  const [inv] = await db()<{ id: string; workspace_id: string; email: string; role: string }[]>`
    select id, workspace_id, email, role from workspace_invitations where token_hash = ${sha256(params.token)} and accepted_at is null and expires_at > now()`;
  if (!inv) throw new AppError("not_found", "This invitation is invalid or has expired.");
  if (inv.email !== params.email.toLowerCase()) throw new AppError("forbidden", `This invitation was sent to ${inv.email}. Sign in with that email to accept it.`);
  await db().begin(async (tx) => {
    await tx`insert into workspace_members (workspace_id, user_id, role) values (${inv.workspace_id}, ${params.userId}, ${inv.role}) on conflict do nothing`;
    await tx`update workspace_invitations set accepted_at = now() where id = ${inv.id}`;
  });
  await audit({ workspaceId: inv.workspace_id, actorId: params.userId, action: "member.joined", resourceType: "workspace", resourceId: inv.workspace_id });
  const [ws] = await db()<{ slug: string }[]>`select slug from workspaces where id = ${inv.workspace_id}`;
  return ws!.slug;
}

export async function updateMember(params: { workspaceId: string; userId: string; memberId: string; role?: "admin" | "member"; canSend?: boolean; remove?: boolean }) {
  const [m] = await db()<{ role: string }[]>`select role from workspace_members where workspace_id = ${params.workspaceId} and user_id = ${params.memberId}`;
  if (!m) throw notFound("Member");
  if (m.role === "owner") throw new AppError("conflict", "The workspace owner can't be changed here.");
  if (params.remove) await db()`delete from workspace_members where workspace_id = ${params.workspaceId} and user_id = ${params.memberId}`;
  else
    await db()`update workspace_members set role = coalesce(${params.role ?? null}, role), can_send_campaigns = coalesce(${params.canSend ?? null}, can_send_campaigns)
               where workspace_id = ${params.workspaceId} and user_id = ${params.memberId}`;
  await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: params.remove ? "member.removed" : "member.updated", resourceType: "workspace", resourceId: params.memberId });
}

export async function revokeInvite(workspaceId: string, inviteId: string) {
  await db()`delete from workspace_invitations where id = ${inviteId} and workspace_id = ${workspaceId} and accepted_at is null`;
}
