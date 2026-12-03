"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { checkoutAction, portalAction } from "@/server/actions/settings";

export function BillingActions({ slug, hasSubscription, configured, plan }: { slug: string; hasSubscription: boolean; configured: boolean; plan: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {plan === "free" && (
        <Button
          variant="accent"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const r = await checkoutAction(slug);
            setBusy(false);
            if (!r.ok) return toast.error(r.error);
            if (r.data.mock) {
              toast.success("Demo mode: trial started without payment.");
              router.refresh();
            } else window.location.href = r.data.url;
          }}
        >
          Start free trial
        </Button>
      )}
      {hasSubscription && configured && (
        <Button
          variant="secondary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const r = await portalAction(slug);
            setBusy(false);
            if (!r.ok) return toast.error(r.error);
            window.location.href = r.data.url;
          }}
        >
          Manage billing
        </Button>
      )}
      {!configured && <span className="text-xs text-text-3">Stripe isn&apos;t configured on this deployment{plan === "free" ? "; the trial starts in demo mode" : ""}.</span>}
    </div>
  );
}
