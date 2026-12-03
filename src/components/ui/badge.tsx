import { cn } from "@/lib/cn";

const tones = {
  neutral: "bg-surface-2 text-text-2 border-border",
  success: "bg-success-soft text-success border-transparent",
  warning: "bg-warning-soft text-warning border-transparent",
  danger: "bg-danger-soft text-danger border-transparent",
  info: "bg-info-soft text-info border-transparent",
  accent: "bg-accent-soft text-accent border-transparent",
} as const;
export type Tone = keyof typeof tones;

export function Badge({ tone = "neutral", className, dot, ...p }: React.HTMLAttributes<HTMLSpanElement> & { tone?: Tone; dot?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11.5px] font-medium whitespace-nowrap", tones[tone], className)} {...p}>
      {dot && <span className="size-1.5 rounded-full bg-current" />}
      {p.children}
    </span>
  );
}

const STATUS_TONE: Record<string, Tone> = {
  published: "success", active: "success", subscribed: "success", completed: "success", delivered: "success", approved: "success", connected: "success", synced: "success", verified: "success", sent: "success", succeeded: "success", trialing: "info",
  draft: "neutral", paused: "warning", pending: "warning", scheduled: "info", sending: "info", queued: "info", pending_approval: "warning", registration_required: "warning", setup_incomplete: "warning", needs_review: "warning", past_due: "warning", partially_completed: "warning", test_only: "info", preview: "neutral",
  unsubscribed: "neutral", canceled: "neutral", archived: "neutral", none: "neutral", not_configured: "neutral", disconnected: "neutral", skipped: "neutral", disabled: "neutral",
  failed: "danger", rejected: "danger", suspended: "danger", error: "danger", expired: "danger", undelivered: "danger",
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  return (
    <Badge tone={STATUS_TONE[status] ?? "neutral"} dot>
      {label ?? status.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase())}
    </Badge>
  );
}
