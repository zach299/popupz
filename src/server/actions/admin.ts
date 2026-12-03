"use server";
import { act, type ActionResult } from "../act";
import { getSessionUser } from "@/lib/auth/session";
import { AppError } from "@/lib/http/errors";
import { adminApproveTrial, adminResolveFlag, adminSetLimits, adminSetSendingPaused, adminUpdateSender, isPlatformAdmin } from "@/lib/admin/service";

async function requireAdmin() {
  const user = await getSessionUser();
  if (!user || !(await isPlatformAdmin(user.id, user.email))) throw new AppError("forbidden", "Platform admins only.");
  return user;
}

export async function adminPauseAction(workspaceId: string, paused: boolean, reason: string): Promise<ActionResult> {
  return act(async () => {
    const u = await requireAdmin();
    await adminSetSendingPaused({ adminId: u.id, workspaceId, paused, reason });
    return null;
  });
}

export async function adminSenderAction(senderId: string, input: { registrationStatus?: string; sendingStatus?: "disabled" | "test_only" | "enabled"; notes?: string }): Promise<ActionResult> {
  return act(async () => {
    const u = await requireAdmin();
    await adminUpdateSender({ adminId: u.id, senderId, ...input });
    return null;
  });
}

export async function adminLimitsAction(workspaceId: string, limits: Record<string, number>): Promise<ActionResult> {
  return act(async () => {
    const u = await requireAdmin();
    await adminSetLimits({ adminId: u.id, workspaceId, limits });
    return null;
  });
}

export async function adminTrialAction(workspaceId: string, approved: boolean): Promise<ActionResult> {
  return act(async () => {
    const u = await requireAdmin();
    await adminApproveTrial({ adminId: u.id, workspaceId, approved });
    return null;
  });
}

export async function adminFlagAction(flagId: string, status: "reviewed" | "dismissed"): Promise<ActionResult> {
  return act(async () => {
    const u = await requireAdmin();
    await adminResolveFlag({ adminId: u.id, flagId, status });
    return null;
  });
}
