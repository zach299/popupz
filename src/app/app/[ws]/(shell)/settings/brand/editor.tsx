"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Hint, Input, Textarea } from "@/components/ui/form";
import type { BrandProfile } from "@/lib/brand/profile";
import { discoverBrandAction, saveBrandAction } from "@/server/actions/settings";

const COLORS = [
  ["primary", "Primary"],
  ["accent", "Accent"],
  ["background", "Background"],
  ["text", "Text"],
  ["muted", "Muted text"],
] as const;

export function BrandEditor({ slug, initial, website, disabled }: { slug: string; initial: BrandProfile; website: string; disabled: boolean }) {
  const router = useRouter();
  const [b, setB] = useState(initial);
  const [url, setUrl] = useState(website);
  const [discovering, setDiscovering] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <fieldset disabled={disabled} className="grid max-w-5xl gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-6">
        <Card>
          <CardHeader title="Import from your website" description="Signal reads your homepage's colors, fonts and logo. Only public pages are fetched." />
          <CardBody>
            <form
              className="flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                setDiscovering(true);
                const r = await discoverBrandAction(slug, url);
                setDiscovering(false);
                if (!r.ok) return toast.error(r.error);
                setB(r.data.profile);
                toast.success("Brand imported. Review it, then save.");
              }}
            >
              <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://yourcompany.com" required />
              <Button type="submit" variant="secondary" disabled={discovering}>{discovering ? <Loader2 className="animate-spin" /> : <Wand2 />} Import</Button>
            </form>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Colors" />
          <CardBody className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            {COLORS.map(([k, l]) => (
              <label key={k} className="flex items-center gap-2.5 text-sm">
                <input type="color" value={b.colors[k]} onChange={(e) => setB({ ...b, colors: { ...b.colors, [k]: e.target.value } })} className="size-8 cursor-pointer rounded border border-border-strong" />
                <span>
                  <span className="block font-medium">{l}</span>
                  <span className="font-mono text-xs text-text-3">{b.colors[k]}</span>
                </span>
              </label>
            ))}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Type & shape" />
          <CardBody className="space-y-4">
            <Field label="Heading font"><Input value={b.typography.heading} onChange={(e) => setB({ ...b, typography: { ...b.typography, heading: e.target.value } })} maxLength={120} /></Field>
            <Field label="Body font"><Input value={b.typography.body} onChange={(e) => setB({ ...b, typography: { ...b.typography, body: e.target.value } })} maxLength={120} /></Field>
            <Field label={`Corner radius · ${b.style.radius}px`}>
              <input type="range" min={0} max={32} value={b.style.radius} onChange={(e) => setB({ ...b, style: { ...b.style, radius: Number(e.target.value) } })} className="w-full accent-[var(--color-accent)]" />
            </Field>
            <Field label="Logo URL" hint="An https:// image URL. Used in popups and signup pages.">
              <Input value={b.logoUrl ?? ""} onChange={(e) => setB({ ...b, logoUrl: e.target.value || null })} placeholder="https://yourcompany.com/logo.svg" />
            </Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Voice" description="Guides AI-written popup copy and issues." />
          <CardBody className="space-y-4">
            <Field label="What you do"><Textarea rows={2} value={b.description ?? ""} onChange={(e) => setB({ ...b, description: e.target.value })} maxLength={1000} /></Field>
            <Field label="Tone"><Input value={b.tone ?? ""} onChange={(e) => setB({ ...b, tone: e.target.value })} maxLength={300} placeholder="Direct, expert, a little dry" /></Field>
          </CardBody>
        </Card>
        <Button
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const r = await saveBrandAction(slug, b);
            setBusy(false);
            if (!r.ok) return toast.error(r.error);
            toast.success("Brand saved. New popups use it; existing popups keep their own styles.");
            router.refresh();
          }}
        >
          Save brand
        </Button>
      </div>
      <div>
        <div className="sticky top-6 rounded-xl p-6 shadow-sm" style={{ background: b.colors.background, color: b.colors.text, borderRadius: b.style.radius, border: "1px solid #0001" }}>
          {b.logoUrl && /^https:\/\//.test(b.logoUrl) && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={b.logoUrl} alt="" className="mb-4 h-7 w-auto" />
          )}
          <div style={{ fontFamily: b.typography.heading, fontWeight: 700, fontSize: 22, lineHeight: 1.2 }}>Get the briefing by text</div>
          <p className="mt-2 text-sm" style={{ fontFamily: b.typography.body, color: b.colors.muted }}>The numbers that matter, twice a month.</p>
          <div className="mt-4 rounded-md border px-3 py-2 text-sm" style={{ borderColor: `${b.colors.muted}55`, borderRadius: Math.min(b.style.radius, 12), color: b.colors.muted }}>(555) 555-0123</div>
          <div className="mt-3 py-2.5 text-center text-sm font-semibold" style={{ background: b.colors.primary, color: "#fff", borderRadius: Math.min(b.style.radius, 12) }}>Subscribe</div>
          <Hint className="mt-3" style={{ color: b.colors.muted }}>Preview</Hint>
        </div>
      </div>
    </fieldset>
  );
}
