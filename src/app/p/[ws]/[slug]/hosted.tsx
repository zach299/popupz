"use client";
import { useEffect, useRef } from "react";
import { renderWidget, type SubmitPayload, type SubmitResult } from "@/lib/widget/renderer";
import type { WidgetSpec } from "@/lib/widget/schema";

function rid(n: number) {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
}

function track(widgetId: string, versionId: string, type: "impression" | "form_start", key: string) {
  fetch("/api/public/pages/events", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ widgetId, versionId, type, key }), keepalive: true, credentials: "omit" }).catch(() => undefined);
}

/** Renders a published signup page with the same renderer as website popups. */
export function HostedPage({ widgetId, versionId, spec }: { widgetId: string; versionId: string; spec: WidgetSpec }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = ref.current!;
    const shadow = host.shadowRoot ?? host.attachShadow({ mode: "open" });
    const submissionKey = rid(20);
    const w = renderWidget(shadow, spec, {
      onImpression: () => track(widgetId, versionId, "impression", submissionKey),
      onFormStart: () => track(widgetId, versionId, "form_start", submissionKey),
      onSubmit: async (p: SubmitPayload): Promise<SubmitResult> => {
        try {
          const res = await fetch("/api/public/pages/submit", {
            method: "POST",
            credentials: "omit",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ widgetId, versionId, submissionKey, stepId: p.stepId, fields: p.fields, smsConsent: p.smsConsent, emailConsent: p.emailConsent, hp: p.hp, elapsedMs: p.elapsedMs, pageUrl: location.href, referrer: document.referrer }),
          });
          const json = (await res.json().catch(() => ({}))) as { error?: { message?: string; details?: { fieldErrors?: Record<string, string> } } };
          if (!res.ok) return { ok: false, error: json.error?.message ?? "Something went wrong. Please try again.", fieldErrors: json.error?.details?.fieldErrors };
          return { ok: true };
        } catch {
          return { ok: false, error: "Network error. Please try again." };
        }
      },
    });
    return () => w.destroy();
  }, [widgetId, versionId, spec]);
  return <div ref={ref} className="w-full max-w-xl" />;
}
