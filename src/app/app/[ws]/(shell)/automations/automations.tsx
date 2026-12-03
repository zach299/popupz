"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Plus, Trash2, Zap } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Field, Hint, Input, Select, Textarea } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/misc";
import { Switch } from "@/components/ui/switch";
import { analyzeSms } from "@/lib/sms/segments";
import { createAutomationFromTemplateAction, deleteAutomationAction, saveAutomationAction, setAutomationStatusAction } from "@/server/actions/automations";

type Step = { delayMinutes: number; sendAt?: string | null; body: string; link?: string | null };
interface Item {
  id: string;
  name: string;
  status: "active" | "paused";
  newsletterId: string;
  trigger: { event: "sms_confirmed" | "widget_submitted"; widgetId?: string | null };
  action: { steps: Step[]; eventName?: string | null };
  sent: number;
  scheduled: number;
}

function localInput(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function Automations({ slug, canManage, templates, newsletters, widgets, items }: { slug: string; canManage: boolean; templates: { key: string; label: string; description: string }[]; newsletters: { id: string; name: string }[]; widgets: { id: string; name: string }[]; items: Item[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const create = async (key: string) => {
    if (!newsletters[0]) return toast.error("Create a newsletter first.");
    setBusy(key);
    const r = await createAutomationFromTemplateAction(slug, key, newsletters[0].id);
    setBusy(null);
    if (!r.ok) return toast.error(r.error);
    toast.success("Created (paused). Review it, then turn it on.");
    router.refresh();
  };
  return (
    <div className="max-w-4xl space-y-6">
      {items.length === 0 && <EmptyState icon={<Zap />} title="No automations yet" description="Start from a template below. New automations are paused until you turn them on." />}
      {items.map((a) => (
        <Editor key={a.id} slug={slug} item={a} newsletters={newsletters} widgets={widgets} canManage={canManage} />
      ))}
      {canManage && (
        <div>
          <div className="mb-2 text-xs font-semibold tracking-wide text-text-3 uppercase">Add from template</div>
          <div className="grid gap-3 sm:grid-cols-3">
            {templates.map((t) => (
              <button key={t.key} type="button" disabled={busy !== null} onClick={() => create(t.key)} className="rounded-xl border border-border bg-surface p-4 text-left hover:border-border-strong disabled:opacity-50 cursor-pointer">
                <div className="flex items-center gap-2 text-sm font-medium"><Plus className="size-4" />{t.label}</div>
                <div className="mt-1 text-xs text-text-2">{t.description}</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Editor({ slug, item, newsletters, widgets, canManage }: { slug: string; item: Item; newsletters: { id: string; name: string }[]; widgets: { id: string; name: string }[]; canManage: boolean }) {
  const router = useRouter();
  const [a, setA] = useState(item);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const setStep = (i: number, p: Partial<Step>) => setA({ ...a, action: { ...a.action, steps: a.action.steps.map((s, j) => (j === i ? { ...s, ...p } : s)) } });
  const usesEvent = a.action.steps.some((s) => s.body.includes("{{event_name"));

  return (
    <Card>
      <CardBody>
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 font-medium">
              {item.name}
              <Badge tone={item.status === "active" ? "success" : "neutral"} dot>{item.status === "active" ? "On" : "Paused"}</Badge>
            </div>
            <div className="text-xs text-text-2">
              When someone {item.trigger.event === "sms_confirmed" ? "confirms their SMS subscription" : "submits a popup"}
              {item.trigger.widgetId ? ` via ${widgets.find((w) => w.id === item.trigger.widgetId)?.name ?? "a popup"}` : ""} · {item.action.steps.length} text{item.action.steps.length === 1 ? "" : "s"} · {item.sent} sent{item.scheduled ? `, ${item.scheduled} scheduled` : ""}
            </div>
          </div>
          {canManage && (
            <>
              <Switch
                checked={item.status === "active"}
                aria-label="Automation on"
                onCheckedChange={async (v) => {
                  const r = await setAutomationStatusAction(slug, item.id, v ? "active" : "paused");
                  if (!r.ok) return toast.error(r.error);
                  router.refresh();
                }}
              />
              <Button variant="ghost" size="sm" onClick={() => setOpen(!open)}>{open ? "Close" : "Edit"}</Button>
            </>
          )}
        </div>
        {open && (
          <form
            className="mt-5 space-y-4 border-t border-border pt-5"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              const r = await saveAutomationAction(slug, item.id, {
                name: a.name,
                newsletterId: a.newsletterId,
                trigger: { event: a.trigger.event, widgetId: a.trigger.widgetId || null },
                action: { eventName: a.action.eventName || null, steps: a.action.steps.map((s) => ({ delayMinutes: s.delayMinutes, sendAt: s.sendAt || null, body: s.body, link: s.link || null })) },
              });
              setBusy(false);
              if (!r.ok) return toast.error(r.error);
              toast.success("Saved.");
              setOpen(false);
              router.refresh();
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Name"><Input value={a.name} onChange={(e) => setA({ ...a, name: e.target.value })} maxLength={120} required /></Field>
              <Field label="Newsletter">
                <Select value={a.newsletterId} onChange={(e) => setA({ ...a, newsletterId: e.target.value })}>
                  {newsletters.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
                </Select>
              </Field>
              <Field label="Trigger">
                <Select value={a.trigger.event} onChange={(e) => setA({ ...a, trigger: { ...a.trigger, event: e.target.value as Item["trigger"]["event"] } })}>
                  <option value="sms_confirmed">Subscriber confirms SMS</option>
                  <option value="widget_submitted">Popup submitted with SMS consent</option>
                </Select>
              </Field>
              <Field label="Only from">
                <Select value={a.trigger.widgetId ?? ""} onChange={(e) => setA({ ...a, trigger: { ...a.trigger, widgetId: e.target.value || null } })}>
                  <option value="">Any popup or page</option>
                  {widgets.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </Select>
              </Field>
              {usesEvent && <Field label="Event name ({{event_name}})"><Input value={a.action.eventName ?? ""} onChange={(e) => setA({ ...a, action: { ...a.action, eventName: e.target.value } })} maxLength={120} /></Field>}
            </div>
            {a.action.steps.map((s, i) => (
              <div key={i} className="space-y-3 rounded-lg border border-border p-4">
                <div className="flex items-center gap-2 text-sm font-medium">
                  Text {i + 1}
                  {a.action.steps.length > 1 && (
                    <Button type="button" variant="ghost" size="icon" className="ml-auto size-7" aria-label="Remove step" onClick={() => setA({ ...a, action: { ...a.action, steps: a.action.steps.filter((_, j) => j !== i) } })}><Trash2 /></Button>
                  )}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Send">
                    <Select value={s.sendAt ? "at" : "after"} onChange={(e) => setStep(i, e.target.value === "at" ? { sendAt: new Date(Date.now() + 864e5).toISOString() } : { sendAt: null })}>
                      <option value="after">After a delay</option>
                      <option value="at">At a specific time</option>
                    </Select>
                  </Field>
                  {s.sendAt ? (
                    <Field label="Date & time"><Input type="datetime-local" value={localInput(s.sendAt)} onChange={(e) => setStep(i, { sendAt: e.target.value ? new Date(e.target.value).toISOString() : null })} /></Field>
                  ) : (
                    <Field label="Hours after trigger"><Input type="number" min={0} max={1440} step={0.5} value={s.delayMinutes / 60} onChange={(e) => setStep(i, { delayMinutes: Math.round(Number(e.target.value) * 60) || 0 })} /></Field>
                  )}
                </div>
                <Field label="Message" hint={`${analyzeSms(s.body).segments} segment(s) before the sender name and opt-out footer.`}>
                  <Textarea rows={3} value={s.body} onChange={(e) => setStep(i, { body: e.target.value })} maxLength={1000} required />
                </Field>
                {s.body.includes("{{link") && <Field label="Link ({{link}})"><Input type="url" value={s.link ?? ""} onChange={(e) => setStep(i, { link: e.target.value })} placeholder="https://…" /></Field>}
              </div>
            ))}
            {a.action.steps.length < 5 && (
              <Button type="button" variant="secondary" size="sm" onClick={() => setA({ ...a, action: { ...a.action, steps: [...a.action.steps, { delayMinutes: 60 * 24, body: "" }] } })}><Plus /> Add text</Button>
            )}
            <Hint>Texts respect each subscriber&apos;s sending window and stop immediately if they opt out. A person enters an automation at most once per day.</Hint>
            <div className="flex justify-between">
              <Button
                type="button"
                variant="ghost"
                className="text-danger"
                onClick={async () => {
                  if (!confirm("Delete this automation? Scheduled texts are canceled.")) return;
                  const r = await deleteAutomationAction(slug, item.id);
                  if (!r.ok) return toast.error(r.error);
                  router.refresh();
                }}
              >
                Delete
              </Button>
              <Button type="submit" disabled={busy}>Save</Button>
            </div>
          </form>
        )}
      </CardBody>
    </Card>
  );
}
