import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/lib/db";
import { getSessionUser, type SessionUser } from "@/lib/auth/session";
import { AppError, forbidden, notFound } from "@/lib/http/errors";

export type Role = "owner" | "admin" | "member";

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  website_url: string | null;
  logo_url: string | null;
  timezone: string;
  billing_status: string;
  plan: "free" | "starter";
  sms_registration_status: string;
  sending_paused: boolean;
  sending_paused_reason: string | null;
  is_demo: boolean;
  limits: Record<string, number>;
  settings: Record<string, unknown>;
  onboarding_completed_at: Date | null;
  created_at: Date;
}

export interface Membership {
  role: Role;
  can_send_campaigns: boolean;
}

export interface WorkspaceContext {
  user: SessionUser;
  workspace: Workspace;
  membership: Membership;
}

export type Permission =
  | "workspace.manage"
  | "workspace.delete"
  | "billing.manage"
  | "members.manage"
  | "integrations.manage"
  | "senders.manage"
  | "widgets.edit"
  | "widgets.publish"
  | "audience.manage"
  | "audience.export"
  | "audience.delete"
  | "campaigns.draft"
  | "campaigns.send"
  | "automations.manage";

export function can(m: Membership, p: Permission): boolean {
  switch (p) {
    case "workspace.delete":
    case "billing.manage":
      return m.role === "owner";
    case "workspace.manage":
    case "members.manage":
    case "integrations.manage":
    case "senders.manage":
    case "automations.manage":
    case "audience.delete":
    case "audience.export":
      return m.role === "owner" || m.role === "admin";
    case "campaigns.send":
      return m.role === "owner" || m.role === "admin" || m.can_send_campaigns;
    case "widgets.edit":
    case "widgets.publish":
    case "audience.manage":
    case "campaigns.draft":
      return true;
  }
}

export function assertCan(ctx: { membership: Membership }, p: Permission) {
  if (!can(ctx.membership, p)) throw forbidden();
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return user;
}

export async function listWorkspacesForUser(userId: string) {
  return db()<{ id: string; name: string; slug: string; role: Role; logo_url: string | null; is_demo: boolean }[]>`
    select w.id, w.name, w.slug, m.role, w.logo_url, w.is_demo
    from workspace_members m join workspaces w on w.id = m.workspace_id
    where m.user_id = ${userId}
    order by w.is_demo, w.created_at`;
}

async function loadContext(userId: string, slug: string) {
  const [row] = await db()<(Workspace & Membership)[]>`
    select w.*, m.role, m.can_send_campaigns
    from workspaces w join workspace_members m on m.workspace_id = w.id and m.user_id = ${userId}
    where w.slug = ${slug}`;
  return row ?? null;
}

/** For pages: resolves the workspace from the URL slug and the session; redirects when unauthenticated. */
export const requireWorkspace = cache(async (slug: string): Promise<WorkspaceContext> => {
  const user = await requireUser();
  const row = await loadContext(user.id, slug);
  if (!row) redirect("/app");
  const { role, can_send_campaigns, ...workspace } = row;
  return { user, workspace: workspace as Workspace, membership: { role, can_send_campaigns } };
});

/**
 * For API routes and server actions: membership is always resolved from the
 * session on the server. Client-supplied workspace ids are never trusted.
 */
export async function workspaceFromRequest(slugOrId: string): Promise<WorkspaceContext> {
  const user = await getSessionUser();
  if (!user) throw new AppError("unauthorized", "Sign in required.");
  const isUuid = /^[0-9a-f-]{36}$/i.test(slugOrId);
  const [row] = isUuid
    ? await db()<(Workspace & Membership)[]>`
        select w.*, m.role, m.can_send_campaigns from workspaces w
        join workspace_members m on m.workspace_id = w.id and m.user_id = ${user.id}
        where w.id = ${slugOrId}`
    : [await loadContext(user.id, slugOrId)];
  if (!row) throw notFound("Workspace");
  const { role, can_send_campaigns, ...workspace } = row;
  return { user, workspace: workspace as Workspace, membership: { role, can_send_campaigns } };
}
