import { db } from "@/lib/db";
import { DEFAULT_SENDING_LIMITS, PLANS, type PlanKey } from "./plans";

export interface Entitlements {
  plan: PlanKey;
  billingStatus: string;
  canPublish: boolean;
  canSendLive: boolean;
  aiGenerationsPerMonth: number;
  monthlyWidgetImpressions: number;
  limits: typeof DEFAULT_SENDING_LIMITS;
  reason?: string;
}

/**
 * Entitlements are derived server-side from billing state written only by
 * verified Stripe webhooks (or platform admins). Clients cannot change them.
 */
export async function entitlements(workspaceId: string): Promise<Entitlements> {
  const [ws] = await db()<{ plan: PlanKey; billing_status: string; limits: Record<string, number>; settings: Record<string, unknown>; is_demo: boolean }[]>`
    select plan, billing_status, limits, settings, is_demo from workspaces where id = ${workspaceId}`;
  if (!ws) throw new Error("workspace not found");
  const active = ws.billing_status === "active" || ws.billing_status === "trialing";
  const approvedTrial = ws.settings?.approvedTrial === true;
  const plan: PlanKey = active ? "starter" : ws.plan === "starter" && ws.billing_status === "past_due" ? "starter" : "free";
  const p = PLANS[plan];
  const limits = { ...DEFAULT_SENDING_LIMITS, ...(ws.limits ?? {}) } as typeof DEFAULT_SENDING_LIMITS;
  return {
    plan,
    billingStatus: ws.billing_status,
    canPublish: active || approvedTrial || ws.billing_status === "past_due" || ws.is_demo,
    canSendLive: active,
    aiGenerationsPerMonth: Number(ws.limits?.aiGenerationsPerMonth ?? p.aiGenerationsPerMonth),
    monthlyWidgetImpressions: Number(ws.limits?.monthlyWidgetImpressions ?? p.monthlyWidgetImpressions),
    limits,
    reason: active ? undefined : ws.billing_status === "past_due" ? "Payment past due — sending is paused until billing is resolved." : "Start a trial to publish popups and send messages.",
  };
}
