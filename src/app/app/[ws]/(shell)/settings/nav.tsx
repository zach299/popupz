"use client";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { cn } from "@/lib/cn";

const ITEMS = [
  ["", "General"],
  ["/newsletters", "Newsletters"],
  ["/brand", "Brand"],
  ["/website", "Website"],
  ["/sms", "SMS sender"],
  ["/team", "Team"],
  ["/billing", "Billing"],
] as const;

export function SettingsNav() {
  const { ws } = useParams<{ ws: string }>();
  const pathname = usePathname();
  const base = `/app/${ws}/settings`;
  return (
    <nav className="mb-8 flex gap-1 overflow-x-auto border-b border-border">
      {ITEMS.map(([href, label]) => {
        const active = pathname === base + href;
        return (
          <Link key={href} href={base + href} className={cn("-mb-px border-b-2 px-3 py-2 text-sm whitespace-nowrap", active ? "border-text font-medium text-text" : "border-transparent text-text-2 hover:text-text")}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
