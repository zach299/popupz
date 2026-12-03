"use client";
import { useEffect, useRef } from "react";
import { renderWidget, type DeviceMode, type RenderedWidget } from "@/lib/widget/renderer";
import type { WidgetSpec } from "@/lib/widget/schema";
import { cn } from "@/lib/cn";

const WIDTHS: Record<DeviceMode, number> = { desktop: 1080, tablet: 768, mobile: 390 };

/**
 * Live preview. Uses the exact renderer the website SDK ships, mounted in a
 * ShadowRoot, so what you see here is what visitors see.
 */
export function Preview({ spec, device, step, onStepChange }: { spec: WidgetSpec; device: DeviceMode; step: number; onStepChange: (i: number) => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const inst = useRef<RenderedWidget | null>(null);
  const stepCb = useRef(onStepChange);
  useEffect(() => {
    stepCb.current = onStepChange;
  }, [onStepChange]);

  useEffect(() => {
    const host = hostRef.current!;
    const shadow = host.shadowRoot ?? host.attachShadow({ mode: "open" });
    inst.current = renderWidget(shadow, spec, {
      preview: true,
      device,
      initialStep: step,
      // Preview submissions never reach the server: they just advance the steps.
      onSubmit: async () => ({ ok: true }),
      onStepChange: (i) => stepCb.current(i),
    });
    return () => {
      inst.current?.destroy();
      inst.current = null;
    };
    // Mount once; later changes go through update().
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    inst.current?.update(spec, { device, initialStep: step });
  }, [spec, device, step]);

  const overlay = spec.type === "modal" || spec.type === "fullscreen";
  const bar = spec.type === "top_bar" || spec.type === "bottom_bar";
  const corner = spec.type === "slide_in" || spec.type === "floating_button";

  return (
    <div className="mx-auto flex h-full flex-col transition-[max-width] duration-300" style={{ maxWidth: WIDTHS[device] }}>
      <div className="flex h-8 shrink-0 items-center gap-1.5 rounded-t-xl border border-b-0 border-border bg-surface-2 px-3">
        <span className="size-2.5 rounded-full bg-border-strong" />
        <span className="size-2.5 rounded-full bg-border-strong" />
        <span className="size-2.5 rounded-full bg-border-strong" />
        <span className="ml-3 h-4 flex-1 rounded bg-surface" />
      </div>
      <div className="relative flex-1 overflow-auto rounded-b-xl border border-border bg-white">
        {/* Placeholder page content so the popup is seen in context. */}
        <div aria-hidden className="space-y-4 p-8 opacity-60">
          <div className="h-6 w-1/3 rounded bg-surface-2" />
          <div className="h-36 rounded-lg bg-surface-2" />
          <div className="grid grid-cols-3 gap-4">
            <div className="h-24 rounded bg-surface-2" />
            <div className="h-24 rounded bg-surface-2" />
            <div className="h-24 rounded bg-surface-2" />
          </div>
          <div className="h-4 w-3/4 rounded bg-surface-2" />
          <div className="h-4 w-2/3 rounded bg-surface-2" />
        </div>
        {overlay ? (
          // The renderer draws its own overlay; in preview it is positioned within this canvas.
          <div ref={hostRef} className="absolute inset-0 overflow-hidden" />
        ) : (
          <div
            className={cn(
              "absolute inset-0 flex overflow-auto",
              bar && (spec.type === "top_bar" ? "items-start" : "items-end"),
              corner && (spec.layout.position === "bottom-left" ? "items-end justify-start p-4" : "items-end justify-end p-4"),
              !bar && !corner && "items-start justify-center p-4 pt-10",
            )}
          >
            <div ref={hostRef} className={cn(bar || (corner && device === "mobile") ? "w-full" : "max-w-full")} />
          </div>
        )}
      </div>
    </div>
  );
}
