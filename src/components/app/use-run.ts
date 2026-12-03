"use client";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import type { ActionResult } from "@/server/act";

/** Run a server action with pending state, error toasts and a route refresh. */
export function useRun() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const run = useCallback(
    async <T,>(fn: () => Promise<ActionResult<T>>, opts: { success?: string; refresh?: boolean } = {}) => {
      setPending(true);
      try {
        const r = await fn();
        if (!r.ok) toast.error(r.error);
        else {
          if (opts.success) toast.success(opts.success);
          if (opts.refresh !== false) router.refresh();
        }
        return r;
      } catch {
        toast.error("Something went wrong. Please try again.");
        return { ok: false as const, error: "network" };
      } finally {
        setPending(false);
      }
    },
    [router],
  );
  return { pending, run };
}
