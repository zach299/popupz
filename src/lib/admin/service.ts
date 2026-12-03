import { db, json } from "@/lib/db";
import { env } from "@/lib/env";
import { AppError, notFound } from "@/lib/http/errors";
import { audit } from "@/lib/audit";

/** Platform administration (operators of this service, not workspace admins). */

export async function isPlatformAdmin(userId: string, email: string) {
  const allow = (env().PLATFORM_ADMIN_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  if (allow.includes(email.toLowerCase())) return true;
  const [r] = await db()`select 1 from platform_admins where user_id = ${userId}`;
  return Boolean(r);
}

export async function adminWorkspaces(search = "") {
  const q = `%${search.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  return db()<{
    id: string;
    name: string;
    slug: string;
    plan: string;
    billing_status: string;
    sending_paused: boolean;
    is_demo: boolean;
    created_at: Date;
    subscribers: number;
    messages_30d: number;
    open_flags: number;
    sender_status: string | null;
  }[]>`
    select w.id, w.name, w.slug, w.plan, w.billing_status, w.sending_paused, w.is_demo, w.created_at,
      (select count(*)::int from subscribers s where s.workspace_id = w.id and s.deleted_at is null) as subscribers,
      (select count(*)::int from messages m where m.workspace_id = w.id and m.direction = 'outbound' and m.created_at > now() - interval '30 days') as messages_30d,
      (select count(*)::int from abuse_flags f where f.workspace_id = w.id and f.status = 'open') as open_flags,
      (select registration_status from sms_senders s where s.workspace_id = w.id order by created_at limit 1) as sender_status
    from workspaces w where w.name ilike ${q} or w.slug ilike ${q}
    order by w.created_at desc limit 200`;
}

export async function adminWorkspaceDetail(workspaceId: string) {
  const [ws] = await db()`select * from workspaces where id = ${workspaceId}`;
  if (!ws) throw notFound("Workspace");
  const [senders, flags, members, jobs, audits] = await Promise.all([
    db()`select id, provider, mode, phone_number, messaging_service_id, business_name, use_case, registration_status, sending_status, status_notes, approved_at from sms_senders where workspace_id = ${workspaceId}`,
    db()`select id, kind, severity, details, status, created_at from abuse_flags where workspace_id = ${workspaceId} order by created_at desc limit 50`,
    db()`select u.email, m.role, m.created_at from workspace_members m join users u on u.id = m.user_id where m.workspace_id = ${workspaceId}`,
    db()`select type, status, count(*)::int as n from jobs where workspace_id = ${workspaceId} and created_at > now() - interval '7 days' group by 1, 2 order by 1, 2`,
    db()`select action, resource_type, actor_type, occurred_at from audit_logs where workspace_id = ${workspaceId} order by occurred_at desc limit 50`,
  ]);
  return { workspace: ws, senders, flags, members, jobs, audits };
}

export async function adminSetSendingPaused(params: { adminId: string; workspaceId: string; paused: boolean; reason: string }) {
  await db()`update workspaces set sending_paused = ${params.paused}, sending_paused_reason = ${params.paused ? params.reason : null} where id = ${params.workspaceId}`;
  await audit({ workspaceId: params.workspaceId, actorId: params.adminId, actorType: "platform_admin", action: params.paused ? "admin.sending_paused" : "admin.sending_resumed", resourceType: "workspace", resourceId: params.workspaceId, metadata: { reason: params.reason } });
}

/** Enabling live sending is a manual, audited platform decision after registration is verified. */
export async function adminUpdateSender(params: { adminId: string; senderId: string; registrationStatus?: string; sendingStatus?: "disabled" | "test_only" | "enabled"; notes?: string }) {
  const [s] = await db()<{ workspace_id: string; registration_status: string }[]>`select workspace_id, registration_status from sms_senders where id = ${params.senderId}`;
  if (!s) throw notFound("Sender");
  const reg = params.registrationStatus ?? s.registration_status;
  if (params.sendingStatus === "enabled" && reg !== "approved") throw new AppError("conflict", "Only approved senders can be enabled for live sending.");
  await db()`
    update sms_senders set registration_status = ${reg}, sending_status = coalesce(${params.sendingStatus ?? null}, sending_status),
      status_notes = coalesce(${params.notes ?? null}, status_notes),
      approved_at = case when ${reg} = 'approved' and approved_at is null then now() else approved_at end,
      approved_by = case when ${reg} = 'approved' and approved_by is null then ${params.adminId}::uuid else approved_by end
    where id = ${params.senderId}`;
  await db()`update workspaces set sms_registration_status = ${reg} where id = ${s.workspace_id}`;
  await audit({ workspaceId: s.workspace_id, actorId: params.adminId, actorType: "platform_admin", action: "admin.sender_updated", resourceType: "sms_sender", resourceId: params.senderId, metadata: { registrationStatus: reg, sendingStatus: params.sendingStatus } });
}

export async function adminSetLimits(params: { adminId: string; workspaceId: string; limits: Record<string, number> }) {
  const allowed = ["dailySegmentLimit", "maxRecipientsPerCampaign", "sendRatePerSecond", "aiGenerationsPerMonth", "monthlyWidgetImpressions"];
  const clean = Object.fromEntries(Object.entries(params.limits).filter(([k, v]) => allowed.includes(k) && Number.isFinite(v) && v >= 0));
  await db()`update workspaces set limits = limits || ${json(clean)} where id = ${params.workspaceId}`;
  await audit({ workspaceId: params.workspaceId, actorId: params.adminId, actorType: "platform_admin", action: "admin.limits_updated", resourceType: "workspace", resourceId: params.workspaceId, metadata: clean });
}

export async function adminApproveTrial(params: { adminId: string; workspaceId: string; approved: boolean }) {
  await db()`update workspaces set settings = settings || ${json({ approvedTrial: params.approved })} where id = ${params.workspaceId}`;
  await audit({ workspaceId: params.workspaceId, actorId: params.adminId, actorType: "platform_admin", action: "admin.trial_approval", resourceType: "workspace", resourceId: params.workspaceId, metadata: { approved: params.approved } });
}

export async function adminResolveFlag(params: { adminId: string; flagId: string; status: "reviewed" | "dismissed" }) {
  const [f] = await db()<{ workspace_id: string }[]>`update abuse_flags set status = ${params.status}, reviewed_by = ${params.adminId}, resolved_at = now() where id = ${params.flagId} returning workspace_id`;
  if (!f) throw notFound("Flag");
  await audit({ workspaceId: f.workspace_id, actorId: params.adminId, actorType: "platform_admin", action: "admin.flag_resolved", resourceType: "abuse_flag", resourceId: params.flagId, metadata: { status: params.status } });
}

export async function platformHealth() {
  const [jobs] = await db()<{ queued: number; overdue: number; dead_24h: number; running: number }[]>`
    select count(*) filter (where status = 'queued')::int as queued,
      count(*) filter (where status = 'queued' and run_at < now() - interval '5 minutes')::int as overdue,
      count(*) filter (where status in ('dead', 'failed') and completed_at > now() - interval '24 hours')::int as dead_24h,
      count(*) filter (where status = 'running')::int as running
    from jobs`;
  const deadByType = await db()<{ type: string; n: number; last_error: string | null }[]>`
    select type, count(*)::int as n, max(last_error) as last_error from jobs where status in ('dead', 'failed') and completed_at > now() - interval '7 days' group by type order by n desc`;
  const [ai] = await db()<{ n: number; cost: number; failed: number }[]>`
    select count(*)::int as n, coalesce(sum(cost_micros), 0)::bigint as cost, count(*) filter (where status = 'failed')::int as failed
    from ai_generations where created_at > now() - interval '30 days'`;
  const [sms] = await db()<{ sent: number; failed: number; cost: number }[]>`
    select count(*) filter (where status not in ('created', 'canceled'))::int as sent, count(*) filter (where status in ('failed', 'undelivered'))::int as failed,
      coalesce(sum(coalesce(reconciled_cost_micros, estimated_cost_micros)) filter (where status not in ('created', 'canceled')), 0)::bigint as cost
    from messages where direction = 'outbound' and created_at > now() - interval '30 days'`;
  return { jobs: jobs!, deadByType, ai: { ...ai!, cost: Number(ai!.cost) }, sms: { ...sms!, cost: Number(sms!.cost) } };
}
