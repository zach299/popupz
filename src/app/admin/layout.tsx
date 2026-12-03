import Link from "next/link";
import { Suspense } from "react";
import { Logo } from "@/components/app/logo";

export const metadata = { title: "Platform admin", robots: { index: false } };

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div className="min-h-screen">
      <header className="flex h-14 items-center gap-3 border-b border-border bg-surface px-6">
        <Link href="/admin"><Logo /></Link>
        <span className="rounded bg-danger-soft px-2 py-0.5 text-xs font-medium text-danger">Platform admin</span>
        <Link href="/app" className="ml-auto text-sm text-text-2 hover:text-text">Back to app</Link>
      </header>
      <div className="mx-auto max-w-6xl px-6 py-8">
        <Suspense fallback={<div className="text-sm text-text-3">Loading…</div>}>{children}</Suspense>
      </div>
    </div>
  );
}
