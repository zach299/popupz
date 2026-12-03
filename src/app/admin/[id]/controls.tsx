"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form";
import { Switch } from "@/components/ui/switch";
import { StatusBadge } from "@/components/ui/badge";
import { adminFlagAction, adminLimitsAction, adminPauseAction, adminSenderAction, adminTrialAction } from "@/server/actions/admin";

function useRun() {
  const router = useRouter();
  return async (p: Promise<{ ok: boolean; error?: string }>, msg = "Saved.") => {
    const r = await p;
    if (!r.ok) return toast.error(r.error ?? "Failed."), false;
    toast.success(msg);
    router.refresh();
    return true;
  };
}

export function PauseControl({ workspaceId, paused, reason }: { workspaceId: string; paused: boolean; reason: string | null }) {
  const run = useRun();
  const [why, setWhy] = useState(reason ?? "");
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-sm">
        <span>Sending paused</span>
        <Switch checked={paused} onCheckedChange={(v) => { if (v && !why.trim()) return toast.error("Give a reason."); void run(adminPauseAction(workspaceId, v, why)); }} />
      </div>
      <Input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Reason (shown to the customer)" />
    </div>
  );
}

export function TrialControl({ workspaceId, approved }: { workspaceId: string; approved: boolean }) {
  const run = useRun();
  return (
    <div className="flex items-center justify-between text-sm">
      <span>Approved for trial sending</span>
      <Switch checked={approved} onCheckedChange={(v) => void run(adminTrialAction(workspaceId, v))} />
    </div>
  );
}

const LIMIT_KEYS = ["dailySegmentLimit", "maxRecipientsPerCampaign", "sendRatePerSecond", "aiGenerationsPerMonth", "monthlyWidgetImpressions"];

export function LimitsForm({ workspaceId, limits }: { workspaceId: string; limits: Record<string, number> }) {
  const run = useRun();
  const [v, setV] = useState<Record<string, string>>(Object.fromEntries(LIMIT_KEYS.map((k) => [k, limits[k] !== undefined ? String(limits[k]) : ""])));
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        const out = Object.fromEntries(Object.entries(v).filter(([, x]) => x !== "").map(([k, x]) => [k, Number(x)]));
        void run(adminLimitsAction(workspaceId, out));
      }}
    >
      {LIMIT_KEYS.map((k) => (
        <div key={k} className="flex items-center gap-3 text-sm">
          <span className="w-52 font-mono text-xs">{k}</span>
          <Input type="number" min={0} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} placeholder="default" className="h-8" />
        </div>
      ))}
      <Button size="sm" type="submit">Save limits</Button>
    </form>
  );
}

interface Sender { id: string; provider: string; phone: string | null; messagingServiceId: string | null; businessName: string | null; useCase: string | null; registration: string; sending: string; notes: string | null }

export function SenderControl({ sender: s }: { sender: Sender }) {
  const run = useRun();
  const [sending, setSending] = useState(s.sending);
  const [notes, setNotes] = useState(s.notes ?? "");
  return (
    <div className="space-y-3 rounded-lg border border-border p-4 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-medium">{s.provider}</span>
        <StatusBadge status={s.registration} />
        <span className="font-mono text-xs">{s.phone} {s.messagingServiceId}</span>
        <span className="text-text-2">{s.businessName} · {s.useCase ?? "use case unknown"}</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-[180px_1fr_auto] sm:items-end">
        <Field label="Sending">
          <Select value={sending} onChange={(e) => setSending(e.target.value)}>
            <option value="disabled">Disabled</option>
            <option value="test_only">Test phones only</option>
            <option value="enabled" disabled={s.registration !== "approved"}>Enabled (live)</option>
          </Select>
        </Field>
        <Field label="Notes (shown to customer)"><Input value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <Button
          onClick={() => {
            if (sending === "enabled" && !confirm("Enable live sending for this workspace? Confirm the A2P campaign is approved for this use case.")) return;
            void run(adminSenderAction(s.id, { sendingStatus: sending as "disabled" | "test_only" | "enabled", notes }));
          }}
        >
          Save
        </Button>
      </div>
    </div>
  );
}

export function FlagActions({ flagId }: { flagId: string }) {
  const run = useRun();
  return (
    <div className="flex gap-1">
      <Button size="sm" variant="secondary" onClick={() => void run(adminFlagAction(flagId, "reviewed"))}>Reviewed</Button>
      <Button size="sm" variant="ghost" onClick={() => void run(adminFlagAction(flagId, "dismissed"))}>Dismiss</Button>
    </div>
  );
}
