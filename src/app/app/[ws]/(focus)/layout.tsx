import { Suspense } from "react";

export default function FocusLayout({ children }: LayoutProps<"/app/[ws]">) {
  return <Suspense fallback={<div className="p-10 text-sm text-text-3">Loading…</div>}>{children}</Suspense>;
}
