import { Suspense } from "react";
import { db } from "@/lib/db";
import { requireWorkspace, listWorkspacesForUser } from "@/lib/workspace/access";
import { entitlements } from "@/lib/billing/entitlements";
import { isPlatformAdmin } from "@/lib/admin/service";
import { Sidebar } from "@/components/app/sidebar";
import { Skeleton } from "@/components/ui/misc";
import { WorkspaceBanner } from "@/components/app/workspace-banner";

async function Shell({ params, children }: { params: Promise<{ ws: string }>; children: React.ReactNode }) {
  const { ws } = await params;
  const c = await requireWorkspace(ws);
  const [list, ent, ai, subs, admin] = await Promise.all([
    listWorkspacesForUser(c.user.id),
    entitlements(c.workspace.id),
    db()<{ n: number }[]>`select count(*)::int as n from ai_generations where workspace_id = ${c.workspace.id} and created_at >= date_trunc('month', now()) and status <> 'rejected'`,
    db()<{ n: number }[]>`select count(*)::int as n from subscribers where workspace_id = ${c.workspace.id} and deleted_at is null`,
    isPlatformAdmin(c.user.id, c.user.email),
  ]);
  return (
    <div className="flex min-h-screen">
      <Sidebar
        slug={c.workspace.slug}
        workspaceName={c.workspace.name}
        workspaces={list}
        user={{ email: c.user.email, name: c.user.name }}
        usage={{ subscribers: subs[0]?.n ?? 0, aiUsed: ai[0]?.n ?? 0, aiLimit: ent.aiGenerationsPerMonth, plan: ent.plan, billingStatus: ent.billingStatus }}
        isAdmin={admin}
      />
      <main className="min-w-0 flex-1">
        <WorkspaceBanner workspace={c.workspace} />
        <div className="mx-auto max-w-6xl px-8 py-8">{children}</div>
      </main>
    </div>
  );
}

function ShellSkeleton() {
  return (
    <div className="flex min-h-screen">
      <div className="w-60 border-r border-border bg-surface" />
      <div className="flex-1 space-y-4 p-8">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40 w-full" />
      </div>
    </div>
  );
}

export default function ShellLayout(props: LayoutProps<"/app/[ws]">) {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <Shell params={props.params}>
        <Suspense fallback={<div className="space-y-4"><Skeleton className="h-8 w-64" /><Skeleton className="h-64 w-full" /></div>}>{props.children}</Suspense>
      </Shell>
    </Suspense>
  );
}
