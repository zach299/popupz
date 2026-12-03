import { Skeleton } from "@/components/ui/misc";

/** Loading state for app pages, shaped like PageHeader + content. */
export function PageSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading">
      <div className="space-y-2">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-4 w-80" />
      </div>
      <div className="space-y-3">
        {Array.from({ length: rows }, (_, i) => (
          <Skeleton key={i} className="h-14 w-full" />
        ))}
      </div>
    </div>
  );
}

export function FullScreenLoading() {
  return <div className="flex h-screen items-center justify-center text-sm text-text-3">Loading…</div>;
}
