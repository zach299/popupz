"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, Blocks, ChevronsUpDown, FileText, LayoutTemplate, LogOut, MessageSquareText, Plus, Settings, Users, Workflow, LifeBuoy, Shield } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { cn } from "@/lib/cn";
import { Logo } from "./logo";
import { logoutAction } from "@/server/actions/auth";

interface Props {
  slug: string;
  workspaceName: string;
  workspaces: { slug: string; name: string; is_demo: boolean }[];
  user: { email: string; name: string | null };
  usage: { subscribers: number; aiUsed: number; aiLimit: number; plan: string; billingStatus: string };
  isAdmin: boolean;
}

export function Sidebar({ slug, workspaceName, workspaces, user, usage, isAdmin }: Props) {
  const path = usePathname();
  const base = `/app/${slug}`;
  const nav = [
    { href: base, label: "Overview", icon: BarChart3, exact: true },
    { href: `${base}/issues`, label: "Issues", icon: MessageSquareText },
    { href: `${base}/subscribers`, label: "Subscribers", icon: Users },
    { href: `${base}/popups`, label: "Popups", icon: LayoutTemplate },
    { href: `${base}/pages`, label: "Signup pages", icon: FileText },
    { href: `${base}/automations`, label: "Automations", icon: Workflow },
    { href: `${base}/integrations`, label: "Integrations", icon: Blocks },
    { href: `${base}/settings`, label: "Settings", icon: Settings },
  ];
  return (
    <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col border-r border-border bg-surface">
      <div className="px-4 pt-4 pb-3">
        <Link href={base}>
          <Logo />
        </Link>
      </div>
      <div className="px-3">
        <DropdownMenu.Root>
          <DropdownMenu.Trigger className="flex w-full items-center justify-between rounded-lg border border-border px-2.5 py-2 text-left text-sm hover:bg-surface-2 cursor-pointer">
            <span className="truncate font-medium">{workspaceName}</span>
            <ChevronsUpDown className="size-3.5 text-text-3" />
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content align="start" sideOffset={6} className="z-50 min-w-56 rounded-xl border border-border bg-surface p-1 shadow-lg">
              {workspaces.map((w) => (
                <DropdownMenu.Item key={w.slug} asChild>
                  <Link href={`/app/${w.slug}`} className={cn("flex items-center justify-between rounded-md px-2.5 py-2 text-sm outline-none data-[highlighted]:bg-surface-2", w.slug === slug && "font-medium")}>
                    <span className="truncate">{w.name}</span>
                    {w.is_demo && <span className="ml-2 rounded bg-accent-soft px-1.5 text-[10px] font-medium text-accent">DEMO</span>}
                  </Link>
                </DropdownMenu.Item>
              ))}
              <DropdownMenu.Separator className="my-1 h-px bg-border" />
              <DropdownMenu.Item asChild>
                <Link href="/onboarding" className="flex items-center gap-2 rounded-md px-2.5 py-2 text-sm text-text-2 outline-none data-[highlighted]:bg-surface-2">
                  <Plus className="size-3.5" /> New workspace
                </Link>
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
      <nav className="mt-4 flex-1 space-y-0.5 px-3">
        {nav.map((n) => {
          const active = n.exact ? path === n.href : path === n.href || path.startsWith(`${n.href}/`);
          return (
            <Link key={n.href} href={n.href} className={cn("flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-text-2 hover:bg-surface-2 hover:text-text", active && "bg-surface-2 font-medium text-text")}>
              <n.icon className="size-4" />
              {n.label}
            </Link>
          );
        })}
        {isAdmin && (
          <Link href="/admin" className="mt-4 flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-text-2 hover:bg-surface-2">
            <Shield className="size-4" /> Platform admin
          </Link>
        )}
      </nav>
      <div className="space-y-3 border-t border-border p-3">
        <Link href={`${base}/settings/billing`} className="block rounded-lg bg-surface-2 px-3 py-2.5 text-xs hover:bg-border/60">
          <div className="flex items-center justify-between">
            <span className="font-medium text-text">{usage.plan === "starter" ? "Starter" : "Preview"}</span>
            <span className="text-text-3">{usage.billingStatus === "trialing" ? "Trial" : usage.billingStatus === "active" ? "Active" : usage.billingStatus === "past_due" ? "Past due" : "Free"}</span>
          </div>
          <div className="mt-2 flex justify-between text-text-2">
            <span>AI generations</span>
            <span className="tabular-nums">{usage.aiUsed}/{usage.aiLimit}</span>
          </div>
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-border">
            <div className="h-full bg-text" style={{ width: `${Math.min(100, (usage.aiUsed / Math.max(1, usage.aiLimit)) * 100)}%` }} />
          </div>
        </Link>
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-xs font-medium">{user.name ?? user.email}</div>
            {user.name && <div className="truncate text-[11px] text-text-3">{user.email}</div>}
          </div>
          <div className="flex items-center">
            <a href="/docs" className="rounded-md p-1.5 text-text-3 hover:bg-surface-2 hover:text-text" title="Help & docs">
              <LifeBuoy className="size-4" />
            </a>
            <form action={logoutAction}>
              <button className="rounded-md p-1.5 text-text-3 hover:bg-surface-2 hover:text-text cursor-pointer" title="Sign out">
                <LogOut className="size-4" />
              </button>
            </form>
          </div>
        </div>
      </div>
    </aside>
  );
}
