"use client";
import { Plus, Trash2 } from "lucide-react";
import type { DisplayConfig, PageRule, WidgetNode, WidgetSpec, WidgetType } from "@/lib/widget/schema";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Hint, Input, Label, Select, Textarea } from "@/components/ui/form";
import { Notice } from "@/components/ui/misc";
import { Switch } from "@/components/ui/switch";

type SetSpec = (fn: (s: WidgetSpec) => WidgetSpec) => void;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function mapNodes(nodes: WidgetNode[], id: string, fn: (n: WidgetNode) => WidgetNode): WidgetNode[] {
  return nodes.map((n) => (n.id === id ? fn(n) : n.children ? { ...n, children: mapNodes(n.children, id, fn) } : n));
}

export function updateNode(spec: WidgetSpec, id: string, fn: (n: WidgetNode) => WidgetNode): WidgetSpec {
  return { ...spec, steps: spec.steps.map((st) => ({ ...st, children: mapNodes(st.children, id, fn) })) };
}

function flatten(nodes: WidgetNode[], out: WidgetNode[] = []) {
  for (const n of nodes) {
    out.push(n);
    if (n.children) flatten(n.children, out);
  }
  return out;
}

const LABELS: Partial<Record<WidgetNode["type"], string>> = {
  heading: "Heading",
  text: "Text",
  button: "Button",
  link: "Link",
  image: "Image",
  logo: "Logo",
  input: "Field",
  select: "Dropdown",
  checkbox: "Checkbox",
  badge: "Badge",
  countdown: "Countdown",
};

const POSITION_FOR: Record<WidgetType, WidgetSpec["layout"]["position"]> = {
  modal: "center",
  slide_in: "bottom-right",
  fullscreen: "fullscreen",
  top_bar: "top",
  bottom_bar: "bottom",
  floating_button: "bottom-right",
  inline: "inline",
  page: "inline",
};

const TYPE_LABELS: Record<WidgetType, string> = {
  modal: "Modal (center)",
  slide_in: "Slide-in (corner)",
  fullscreen: "Full screen",
  top_bar: "Top bar",
  bottom_bar: "Bottom bar",
  floating_button: "Floating button",
  inline: "Inline embed",
  page: "Hosted page",
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 border-b border-border px-4 py-4 last:border-0">
      <h3 className="text-xs font-semibold tracking-wide text-text-3 uppercase">{title}</h3>
      {children}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Content
// ---------------------------------------------------------------------------

export function ContentPanel({ spec, setSpec, step }: { spec: WidgetSpec; setSpec: SetSpec; step: number }) {
  const current = spec.steps[step] ?? spec.steps[0]!;
  const nodes = flatten(current.children).filter((n) => LABELS[n.type] && !(n.type === "checkbox" && n.consent === "sms"));
  const set = (id: string, fn: (n: WidgetNode) => WidgetNode) => setSpec((s) => updateNode(s, id, fn));
  return (
    <div>
      <Section title="Popup">
        <Field label="Internal name">
          <Input value={spec.name} maxLength={80} onChange={(e) => setSpec((s) => ({ ...s, name: e.target.value }))} />
        </Field>
      </Section>
      <Section title={`Step: ${current.name || current.id}`}>
        {nodes.length === 0 && <Hint>No editable content on this step.</Hint>}
        {nodes.map((n) => (
          <div key={n.id} className="space-y-2 rounded-lg border border-border p-3">
            <div className="text-xs font-medium text-text-2">{LABELS[n.type]}{n.field ? ` · ${n.field.key.replace(/_/g, " ")}` : ""}</div>
            {(n.type === "heading" || n.type === "text" || n.type === "badge" || n.type === "button" || n.type === "link" || (n.type === "checkbox" && n.consent !== "sms")) &&
              (n.type === "text" ? (
                <Textarea rows={3} value={n.text ?? ""} maxLength={1200} onChange={(e) => set(n.id, (x) => ({ ...x, text: e.target.value }))} />
              ) : (
                <Input value={n.text ?? ""} maxLength={300} onChange={(e) => set(n.id, (x) => ({ ...x, text: e.target.value }))} aria-label={`${LABELS[n.type]} text`} />
              ))}
            {n.type === "link" && <Input placeholder="https://…" value={n.href ?? ""} onChange={(e) => set(n.id, (x) => ({ ...x, href: e.target.value || undefined }))} aria-label="Link URL" />}
            {n.type === "button" && n.action?.type === "link" && (
              <Input placeholder="https://…" value={n.action.href ?? ""} onChange={(e) => set(n.id, (x) => ({ ...x, action: { ...x.action!, href: e.target.value || undefined } }))} aria-label="Button URL" />
            )}
            {(n.type === "image" || n.type === "logo") && (
              <>
                <Input placeholder="https://… (image URL)" value={n.src ?? ""} onChange={(e) => set(n.id, (x) => ({ ...x, src: e.target.value || undefined }))} aria-label="Image URL" />
                <Input placeholder="Alt text" value={n.alt ?? ""} onChange={(e) => set(n.id, (x) => ({ ...x, alt: e.target.value }))} aria-label="Alt text" />
              </>
            )}
            {(n.type === "input" || n.type === "select") && n.field && (
              <>
                <Input placeholder="Label" value={n.field.label ?? ""} onChange={(e) => set(n.id, (x) => ({ ...x, field: { ...x.field!, label: e.target.value } }))} aria-label="Field label" />
                <Input placeholder="Placeholder" value={n.field.placeholder ?? ""} onChange={(e) => set(n.id, (x) => ({ ...x, field: { ...x.field!, placeholder: e.target.value } }))} aria-label="Field placeholder" />
                {n.field.key !== "phone" && (
                  <Checkbox checked={Boolean(n.field.required)} onChange={(e) => set(n.id, (x) => ({ ...x, field: { ...x.field!, required: e.target.checked } }))} label="Required" />
                )}
              </>
            )}
            {n.type === "countdown" && (
              <Input
                type="datetime-local"
                value={n.targetDate ? n.targetDate.slice(0, 16) : ""}
                onChange={(e) => set(n.id, (x) => ({ ...x, targetDate: e.target.value ? new Date(e.target.value).toISOString() : undefined }))}
                aria-label="Countdown end"
              />
            )}
          </div>
        ))}
        <Hint>For layout changes (add a field, an image column, a second step), ask the AI on the left.</Hint>
      </Section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Style
// ---------------------------------------------------------------------------

function ColorInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const hex = /^#[0-9a-f]{6}$/i.test(value) ? value : "#000000";
  return (
    <label className="flex items-center gap-2 text-[13px]">
      <input type="color" value={hex} onChange={(e) => onChange(e.target.value)} className="size-7 shrink-0 cursor-pointer rounded border border-border-strong" />
      <span className="min-w-0">
        <span className="block truncate">{label}</span>
        <span className="font-mono text-[11px] text-text-3">{value}</span>
      </span>
    </label>
  );
}

export function StylePanel({ spec, setSpec, kind }: { spec: WidgetSpec; setSpec: SetSpec; kind: "popup" | "signup_page" }) {
  const theme = (k: keyof WidgetSpec["theme"], v: string | number) => setSpec((s) => ({ ...s, theme: { ...s.theme, [k]: v } }));
  const layout = <K extends keyof WidgetSpec["layout"]>(k: K, v: WidgetSpec["layout"][K]) => setSpec((s) => ({ ...s, layout: { ...s.layout, [k]: v } }));
  const types = (Object.keys(TYPE_LABELS) as WidgetType[]).filter((t) => (kind === "signup_page" ? t === "page" : t !== "page"));
  return (
    <div>
      <Section title="Format">
        <Field label="Display as">
          <Select
            value={spec.type}
            disabled={kind === "signup_page"}
            onChange={(e) => {
              const type = e.target.value as WidgetType;
              setSpec((s) => ({ ...s, type, layout: { ...s.layout, position: POSITION_FOR[type], overlayOpacity: type === "modal" || type === "fullscreen" ? Math.max(s.layout.overlayOpacity, 0.3) : 0 } }));
            }}
          >
            {types.map((t) => (
              <option key={t} value={t}>{TYPE_LABELS[t]}</option>
            ))}
          </Select>
        </Field>
        {(spec.type === "slide_in" || spec.type === "floating_button") && (
          <Field label="Corner">
            <Select value={spec.layout.position} onChange={(e) => layout("position", e.target.value as "bottom-right" | "bottom-left")}>
              <option value="bottom-right">Bottom right</option>
              <option value="bottom-left">Bottom left</option>
            </Select>
          </Field>
        )}
        {spec.type === "floating_button" && (
          <Field label="Button label">
            <Input value={spec.layout.launcherLabel ?? ""} maxLength={40} onChange={(e) => layout("launcherLabel", e.target.value)} />
          </Field>
        )}
        {spec.type === "inline" && (
          <Field label="Mount element id" hint={<>Add <code>&lt;div id=&quot;{spec.layout.mountId || "signal-signup"}&quot;&gt;&lt;/div&gt;</code> where it should appear.</>}>
            <Input value={spec.layout.mountId ?? ""} placeholder="signal-signup" onChange={(e) => layout("mountId", e.target.value || undefined)} />
          </Field>
        )}
        <Field label={`Width · ${spec.layout.width}px`}>
          <input type="range" min={280} max={spec.type === "top_bar" || spec.type === "bottom_bar" ? 1200 : 900} step={10} value={spec.layout.width} onChange={(e) => layout("width", Number(e.target.value))} className="w-full accent-[var(--color-accent)]" />
        </Field>
        <Field label="Animation">
          <Select value={spec.layout.animation} onChange={(e) => layout("animation", e.target.value as WidgetSpec["layout"]["animation"])}>
            <option value="none">None</option>
            <option value="fade">Fade</option>
            <option value="slide-up">Slide up</option>
            <option value="scale">Scale</option>
          </Select>
        </Field>
      </Section>
      <Section title="Colors">
        <div className="grid grid-cols-2 gap-3">
          <ColorInput label="Button" value={spec.theme.primaryColor} onChange={(v) => theme("primaryColor", v)} />
          <ColorInput label="Button text" value={spec.theme.primaryTextColor} onChange={(v) => theme("primaryTextColor", v)} />
          <ColorInput label="Background" value={spec.theme.backgroundColor} onChange={(v) => theme("backgroundColor", v)} />
          <ColorInput label="Text" value={spec.theme.textColor} onChange={(v) => theme("textColor", v)} />
          <ColorInput label="Muted text" value={spec.theme.mutedColor} onChange={(v) => theme("mutedColor", v)} />
          <ColorInput label="Borders" value={spec.theme.borderColor} onChange={(v) => theme("borderColor", v)} />
        </div>
        <Hint>Low-contrast combinations are corrected automatically when you save so text stays readable.</Hint>
      </Section>
      <Section title="Shape & type">
        <Field label={`Corner radius · ${spec.theme.radius}px`}>
          <input type="range" min={0} max={40} value={spec.theme.radius} onChange={(e) => theme("radius", Number(e.target.value))} className="w-full accent-[var(--color-accent)]" />
        </Field>
        <Field label={`Button radius · ${spec.theme.buttonRadius}px`}>
          <input type="range" min={0} max={40} value={Math.min(spec.theme.buttonRadius, 40)} onChange={(e) => theme("buttonRadius", Number(e.target.value))} className="w-full accent-[var(--color-accent)]" />
        </Field>
        <Field label="Body font" hint="CSS font stack, e.g. Inter, system-ui, sans-serif">
          <Input value={spec.theme.fontFamily} onChange={(e) => theme("fontFamily", e.target.value)} />
        </Field>
        <Field label="Heading font">
          <Input value={spec.theme.headingFontFamily} onChange={(e) => theme("headingFontFamily", e.target.value)} />
        </Field>
      </Section>
      {(spec.type === "modal" || spec.type === "fullscreen") && (
        <Section title="Overlay">
          <ColorInput label="Overlay color" value={spec.layout.overlayColor} onChange={(v) => layout("overlayColor", v)} />
          <Field label={`Opacity · ${Math.round(spec.layout.overlayOpacity * 100)}%`}>
            <input type="range" min={0} max={0.95} step={0.05} value={spec.layout.overlayOpacity} onChange={(e) => layout("overlayOpacity", Number(e.target.value))} className="w-full accent-[var(--color-accent)]" />
          </Field>
          <div className="flex items-center justify-between text-sm">
            <Label>Close when clicking outside</Label>
            <Switch checked={spec.layout.closeOnOverlayClick} onCheckedChange={(v) => layout("closeOnOverlayClick", v)} />
          </div>
        </Section>
      )}
      {kind === "popup" && (
        <Section title="Close">
          <div className="flex items-center justify-between text-sm">
            <Label>Show close button</Label>
            <Switch checked={spec.layout.showCloseButton} onCheckedChange={(v) => layout("showCloseButton", v)} />
          </div>
          {!spec.layout.showCloseButton && spec.type !== "inline" && <Notice tone="warning">Visitors must always be able to dismiss a popup. Keep a close button or a “No thanks” link.</Notice>}
        </Section>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Targeting / trigger / frequency
// ---------------------------------------------------------------------------

const RULE_OPS: { value: PageRule["op"]; label: string }[] = [
  { value: "path_equals", label: "Path is" },
  { value: "path_starts_with", label: "Path starts with" },
  { value: "not_path_starts_with", label: "Path doesn't start with" },
  { value: "contains", label: "URL contains" },
  { value: "not_contains", label: "URL doesn't contain" },
  { value: "equals", label: "URL is exactly" },
  { value: "starts_with", label: "URL starts with" },
];

const SOURCES = [
  ["direct", "Direct"],
  ["paid", "Paid ads"],
  ["organic_search", "Search"],
  ["social", "Social"],
  ["referral", "Other sites"],
] as const;

function listToText(v: string[]) {
  return v.join(", ");
}
function textToList(v: string) {
  return v.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 20);
}

export function TargetingPanel({ spec, setSpec }: { spec: WidgetSpec; setSpec: SetSpec }) {
  const t = spec.display.targeting;
  const setT = (fn: (t: DisplayConfig["targeting"]) => DisplayConfig["targeting"]) => setSpec((s) => ({ ...s, display: { ...s.display, targeting: fn(s.display.targeting) } }));
  return (
    <div>
      <Section title="Pages">
        <Select value={t.pages.mode} onChange={(e) => setT((x) => ({ ...x, pages: { ...x.pages, mode: e.target.value as "all" | "rules" } }))}>
          <option value="all">Every page</option>
          <option value="rules">Only pages matching rules</option>
        </Select>
        {t.pages.mode === "rules" && (
          <div className="space-y-2">
            {t.pages.rules.map((r, i) => (
              <div key={i} className="flex gap-1.5">
                <Select className="w-[46%]" value={r.op} onChange={(e) => setT((x) => ({ ...x, pages: { ...x.pages, rules: x.pages.rules.map((y, j) => (j === i ? { ...y, op: e.target.value as PageRule["op"] } : y)) } }))}>
                  {RULE_OPS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </Select>
                <Input value={r.value} placeholder="/blog" onChange={(e) => setT((x) => ({ ...x, pages: { ...x.pages, rules: x.pages.rules.map((y, j) => (j === i ? { ...y, value: e.target.value } : y)) } }))} aria-label="Rule value" />
                <Button variant="ghost" size="icon" aria-label="Remove rule" onClick={() => setT((x) => ({ ...x, pages: { ...x.pages, rules: x.pages.rules.filter((_, j) => j !== i) } }))}>
                  <Trash2 />
                </Button>
              </div>
            ))}
            <Button variant="secondary" size="sm" onClick={() => setT((x) => ({ ...x, pages: { ...x.pages, rules: [...x.pages.rules, { op: "path_starts_with", value: "/" }] } }))}>
              <Plus /> Add rule
            </Button>
            <Hint>Shows when any “is / starts with / contains” rule matches and every “doesn&apos;t” rule holds.</Hint>
          </div>
        )}
      </Section>
      <Section title="Devices">
        <div className="flex gap-4">
          {(["desktop", "tablet", "mobile"] as const).map((d) => (
            <Checkbox
              key={d}
              checked={t.devices.includes(d)}
              label={d[0]!.toUpperCase() + d.slice(1)}
              onChange={(e) => setT((x) => ({ ...x, devices: e.target.checked ? [...new Set([...x.devices, d])] : x.devices.length > 1 ? x.devices.filter((y) => y !== d) : x.devices }))}
            />
          ))}
        </div>
      </Section>
      <Section title="Visitors">
        <Select value={t.visitors.type} onChange={(e) => setT((x) => ({ ...x, visitors: { ...x.visitors, type: e.target.value as "all" | "new" | "returning" } }))}>
          <option value="all">All visitors</option>
          <option value="new">New visitors</option>
          <option value="returning">Returning visitors</option>
        </Select>
        <Field label="Minimum pages viewed this session">
          <Input type="number" min={0} max={100} value={t.visitors.minPageViewsThisSession} onChange={(e) => setT((x) => ({ ...x, visitors: { ...x.visitors, minPageViewsThisSession: Math.max(0, Number(e.target.value) || 0) } }))} />
        </Field>
        <Hint>Visitor history is stored first-party on your own domain only. Signal does not fingerprint or track visitors across sites.</Hint>
      </Section>
      <Section title="Traffic source">
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {SOURCES.map(([v, l]) => (
            <Checkbox
              key={v}
              checked={t.traffic.sources.includes(v)}
              label={l}
              onChange={(e) => setT((x) => ({ ...x, traffic: { ...x.traffic, sources: e.target.checked ? [...x.traffic.sources, v] : x.traffic.sources.filter((y) => y !== v) } }))}
            />
          ))}
        </div>
        <Hint>None selected means any source.</Hint>
        <Field label="utm_source is one of">
          <Input placeholder="linkedin, newsletter" value={listToText(t.traffic.utmSource)} onChange={(e) => setT((x) => ({ ...x, traffic: { ...x.traffic, utmSource: textToList(e.target.value) } }))} />
        </Field>
        <Field label="utm_campaign is one of">
          <Input value={listToText(t.traffic.utmCampaign)} onChange={(e) => setT((x) => ({ ...x, traffic: { ...x.traffic, utmCampaign: textToList(e.target.value) } }))} />
        </Field>
        <Field label="Referrer domain is one of">
          <Input placeholder="news.ycombinator.com" value={listToText(t.traffic.referrerDomains)} onChange={(e) => setT((x) => ({ ...x, traffic: { ...x.traffic, referrerDomains: textToList(e.target.value) } }))} />
        </Field>
      </Section>
    </div>
  );
}

export function TriggerPanel({ spec, setSpec }: { spec: WidgetSpec; setSpec: SetSpec }) {
  const tr = spec.display.trigger;
  const fq = spec.display.frequency;
  const setTr = (p: Partial<DisplayConfig["trigger"]>) => setSpec((s) => ({ ...s, display: { ...s.display, trigger: { ...s.display.trigger, ...p } } }));
  const setFq = (p: Partial<DisplayConfig["frequency"]>) => setSpec((s) => ({ ...s, display: { ...s.display, frequency: { ...s.display.frequency, ...p } } }));
  const embedded = spec.type === "inline" || spec.type === "page";
  return (
    <div>
      <Section title="When to show">
        {embedded ? (
          <Hint>{spec.type === "page" ? "Hosted pages show immediately." : "Inline embeds render as soon as the page loads."}</Hint>
        ) : (
          <>
            <Select value={tr.type} onChange={(e) => setTr({ type: e.target.value as DisplayConfig["trigger"]["type"] })}>
              <option value="immediate">Immediately</option>
              <option value="delay">After a delay</option>
              <option value="scroll">After scrolling</option>
              <option value="exit_intent">On exit intent</option>
              <option value="page_views">After N page views</option>
              <option value="click">When an element is clicked</option>
              <option value="manual">Only via Signal.open()</option>
            </Select>
            {tr.type === "delay" && (
              <Field label="Seconds">
                <Input type="number" min={0} max={600} value={tr.delaySeconds} onChange={(e) => setTr({ delaySeconds: Math.min(600, Math.max(0, Number(e.target.value) || 0)) })} />
              </Field>
            )}
            {tr.type === "scroll" && (
              <Field label={`Scroll depth · ${tr.scrollPercent}%`}>
                <input type="range" min={5} max={100} step={5} value={tr.scrollPercent} onChange={(e) => setTr({ scrollPercent: Number(e.target.value) })} className="w-full accent-[var(--color-accent)]" />
              </Field>
            )}
            {tr.type === "page_views" && (
              <Field label="Page views this session">
                <Input type="number" min={1} max={50} value={tr.pageViews} onChange={(e) => setTr({ pageViews: Math.min(50, Math.max(1, Number(e.target.value) || 1)) })} />
              </Field>
            )}
            {tr.type === "click" && (
              <Field label="Element" hint={<>An <code>#id</code>, <code>.class</code>, or a name used as <code>data-signal-open=&quot;name&quot;</code>.</>}>
                <Input value={tr.clickSelector ?? ""} placeholder="#subscribe" onChange={(e) => setTr({ clickSelector: e.target.value || undefined })} />
              </Field>
            )}
            {tr.type === "exit_intent" && (
              <Field label="On phones and tablets" hint="Exit intent needs a mouse. Choose what happens on touch devices.">
                <Select value={tr.mobileFallback} onChange={(e) => setTr({ mobileFallback: e.target.value as "none" | "delay" | "scroll" })}>
                  <option value="scroll">Show after scrolling instead</option>
                  <option value="delay">Show after a delay instead</option>
                  <option value="none">Don&apos;t show</option>
                </Select>
              </Field>
            )}
            {tr.type === "manual" && <Hint>Call <code>window.Signal.open(&quot;{"<popup id>"}&quot;)</code> from your own code.</Hint>}
          </>
        )}
      </Section>
      {!embedded && (
        <Section title="How often">
          <Select value={fq.type} onChange={(e) => setFq({ type: e.target.value as DisplayConfig["frequency"]["type"] })}>
            <option value="every_page_view">Every page view</option>
            <option value="once_per_session">Once per session</option>
            <option value="once_per_day">At most once a day</option>
            <option value="once_per_7_days">At most once a week</option>
            <option value="once_per_30_days">At most once a month</option>
            <option value="custom">Custom</option>
          </Select>
          {fq.type === "custom" && (
            <Field label="Days between showings">
              <Input type="number" min={1} max={365} value={fq.customDays} onChange={(e) => setFq({ customDays: Math.min(365, Math.max(1, Number(e.target.value) || 1)) })} />
            </Field>
          )}
          <Field label="After someone closes it, hide for (days)">
            <Input type="number" min={0} max={365} value={fq.hideAfterDismissDays} onChange={(e) => setFq({ hideAfterDismissDays: Math.min(365, Math.max(0, Number(e.target.value) || 0)) })} />
          </Field>
          <div className="flex items-center justify-between text-sm">
            <Label>Never show again after subscribing</Label>
            <Switch checked={fq.hideAfterSubmit} onCheckedChange={(v) => setFq({ hideAfterSubmit: v })} />
          </div>
        </Section>
      )}
    </div>
  );
}

export function ConsentPanel({ spec, slug, newsletters, newsletterId, onNewsletter }: { spec: WidgetSpec; slug: string; newsletters: { id: string; name: string }[]; newsletterId: string | null; onNewsletter: (id: string) => void }) {
  return (
    <div>
      <Section title="Newsletter">
        <Select value={newsletterId ?? ""} onChange={(e) => onNewsletter(e.target.value)}>
          {newsletters.map((n) => (
            <option key={n.id} value={n.id}>{n.name}</option>
          ))}
        </Select>
        <Hint>Subscribers who opt in join this newsletter. The disclosure below names it.</Hint>
      </Section>
      <Section title="SMS disclosure (shown to visitors)">
        <div className="rounded-lg border border-border bg-surface-2 p-3 text-[13px] leading-relaxed text-text-2">{spec.consent.smsDisclosure}</div>
        <div className="text-[13px]">
          <span className="text-text-3">Checkbox: </span>
          {spec.consent.smsCheckboxLabel}
        </div>
        <Notice tone="info">
          Consent language is generated from your newsletter and workspace settings and can&apos;t be changed here or by AI. The SMS checkbox is never pre-checked and isn&apos;t required to submit an email.
        </Notice>
        <div className="flex flex-wrap gap-2">
          <a href={`/app/${slug}/settings/newsletters`} className="text-[13px] underline">Edit newsletter details</a>
          <a href={`/app/${slug}/settings`} className="text-[13px] underline">Privacy & terms links</a>
        </div>
        {(!spec.consent.privacyUrl || !spec.consent.termsUrl) && <Notice tone="warning">Add your privacy policy and SMS terms URLs in Settings before going live.</Notice>}
      </Section>
    </div>
  );
}
