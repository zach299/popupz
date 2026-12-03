"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Loader2, Sparkles, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { Logo } from "@/components/app/logo";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Textarea } from "@/components/ui/form";
import { Notice } from "@/components/ui/misc";
import { streamAi } from "@/components/app/ai-stream";
import type { BrandProfile } from "@/lib/brand/profile";
import { completeOnboardingAction, discoverBrandAction, saveBrandAction, saveNewsletterAction } from "@/server/actions/settings";
import { createFromTemplateAction } from "@/server/actions/widgets";

interface NewsletterDraft {
  id: string;
  name: string;
  description: string | null;
  frequencyLabel: string;
  doubleOptIn: boolean;
  welcomeMessage: string | null;
  confirmationMessage: string | null;
}

const PROMPTS = [
  "A clean slide-in that invites readers to get our weekly B2B growth briefing by text. Collect email first, then mobile number.",
  "An exit-intent modal offering our 2026 benchmark report, delivered by text. Image on the right, bold headline.",
  "A minimal top bar inviting visitors to get event reminders by SMS for our upcoming webinar.",
];

export function Wizard({ slug, workspaceName, website, brand: initialBrand, brandSource, newsletter }: { slug: string; workspaceName: string; website: string | null; brand: BrandProfile; brandSource: string; newsletter: NewsletterDraft | null }) {
  const router = useRouter();
  const [step, setStep] = useState(2);
  const [brand, setBrand] = useState(initialBrand);
  const [discovering, setDiscovering] = useState(false);
  const [discoveryNote, setDiscoveryNote] = useState<string | null>(null);
  const [nl, setNl] = useState<NewsletterDraft | null>(newsletter);
  const [prompt, setPrompt] = useState(PROMPTS[0]!);
  const [streamText, setStreamText] = useState("");
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current || !website || brandSource !== "default") return;
    started.current = true;
    setDiscovering(true);
    discoverBrandAction(slug, website).then((r) => {
      setDiscovering(false);
      if (r.ok) {
        setBrand(r.data.profile);
        setDiscoveryNote(`Found ${r.data.signals.colors.length} colors${r.data.signals.fonts.length ? ` and ${r.data.signals.fonts.join(", ")}` : ""} on ${new URL(website).hostname}.`);
      } else setDiscoveryNote(`${r.error} We've started you with a neutral palette — adjust it below.`);
    });
  }, [slug, website, brandSource]);

  const color = (k: keyof BrandProfile["colors"], label: string) =>
    k === "secondary" ? null : (
      <label className="flex items-center gap-2.5 text-sm">
        <input type="color" value={brand.colors[k] as string} onChange={(e) => setBrand({ ...brand, colors: { ...brand.colors, [k]: e.target.value } })} className="size-8 cursor-pointer rounded border border-border-strong bg-transparent" />
        <span>
          <span className="block font-medium">{label}</span>
          <span className="font-mono text-xs text-text-3">{brand.colors[k] as string}</span>
        </span>
      </label>
    );

  return (
    <main className="flex min-h-screen flex-col items-center px-4 py-14">
      <Link href={`/app/${slug}`}><Logo className="text-lg" /></Link>
      <div className="mt-12 w-full max-w-xl">
        <div className="mb-2 text-xs font-medium tracking-wide text-text-3 uppercase">Step {step} of 4</div>

        {step === 2 && (
          <section>
            <h1 className="text-2xl font-semibold tracking-tight">Your brand</h1>
            <p className="mt-2 text-sm text-text-2">Popups and signup pages use these colors and fonts. You can change them any time.</p>
            {discovering ? (
              <div className="mt-8 flex items-center gap-3 rounded-xl border border-border bg-surface p-5 text-sm text-text-2">
                <Loader2 className="size-4 animate-spin" /> Reading {website ? new URL(website).hostname : "your website"}…
              </div>
            ) : (
              <div className="mt-6 space-y-5 rounded-xl border border-border bg-surface p-5">
                {discoveryNote && <p className="text-sm text-text-2">{discoveryNote}</p>}
                <div className="grid grid-cols-2 gap-4">
                  {color("primary", "Primary")}
                  {color("accent", "Accent")}
                  {color("background", "Background")}
                  {color("text", "Text")}
                </div>
                <Field label="Heading font" hint="A CSS font stack. Fonts load from the visitor's device or your site.">
                  <Input value={brand.typography.heading} onChange={(e) => setBrand({ ...brand, typography: { ...brand.typography, heading: e.target.value } })} />
                </Field>
                <div className="rounded-lg p-5" style={{ background: brand.colors.background, color: brand.colors.text, border: "1px solid #0001" }}>
                  <div style={{ fontFamily: brand.typography.heading, fontWeight: 700, fontSize: 20 }}>Get the {workspaceName} briefing by text</div>
                  <div className="mt-1 text-sm opacity-75" style={{ fontFamily: brand.typography.body }}>Two short texts a month. No spam, unsubscribe anytime.</div>
                  <div className="mt-3 inline-block rounded-md px-4 py-2 text-sm font-semibold" style={{ background: brand.colors.primary, color: "#fff" }}>Subscribe</div>
                </div>
              </div>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <Button
                disabled={discovering || busy}
                onClick={async () => {
                  setBusy(true);
                  const r = await saveBrandAction(slug, brand);
                  setBusy(false);
                  if (!r.ok) return toast.error(r.error);
                  setStep(3);
                }}
              >
                Looks good
              </Button>
            </div>
          </section>
        )}

        {step === 3 && nl && (
          <section>
            <h1 className="text-2xl font-semibold tracking-tight">Your SMS newsletter</h1>
            <p className="mt-2 text-sm text-text-2">This is what people subscribe to. The name and frequency appear in your signup disclosure.</p>
            <div className="mt-6 space-y-4 rounded-xl border border-border bg-surface p-5">
              <Field label="Newsletter name">
                <Input value={nl.name} onChange={(e) => setNl({ ...nl, name: e.target.value })} />
              </Field>
              <Field label="How often you'll text" hint='Shown to subscribers, e.g. "Up to 4 msgs/month". Be honest — carriers check.'>
                <Input value={nl.frequencyLabel} onChange={(e) => setNl({ ...nl, frequencyLabel: e.target.value })} />
              </Field>
              <Field label="Welcome message" hint="Sent right after someone subscribes (and confirms).">
                <Textarea rows={3} value={nl.welcomeMessage ?? ""} onChange={(e) => setNl({ ...nl, welcomeMessage: e.target.value })} />
              </Field>
              <Checkbox
                checked={nl.doubleOptIn}
                onChange={(e) => setNl({ ...nl, doubleOptIn: e.target.checked })}
                label={<><strong className="text-text">Require confirmation (recommended).</strong> New subscribers reply Y before receiving issues. This protects you from typos and fake signups.</>}
              />
            </div>
            <div className="mt-6 flex justify-between gap-2">
              <Button variant="ghost" onClick={() => setStep(2)}>Back</Button>
              <Button
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  const r = await saveNewsletterAction(slug, nl.id, { name: nl.name, description: nl.description, frequencyLabel: nl.frequencyLabel, doubleOptIn: nl.doubleOptIn, welcomeMessage: nl.welcomeMessage, confirmationMessage: nl.confirmationMessage });
                  setBusy(false);
                  if (!r.ok) return toast.error(r.error);
                  setStep(4);
                }}
              >
                Continue
              </Button>
            </div>
          </section>
        )}

        {step === 4 && (
          <section>
            <h1 className="text-2xl font-semibold tracking-tight">Design your first popup</h1>
            <p className="mt-2 text-sm text-text-2">Describe it in plain English. You&apos;ll be able to refine it in the builder before anything goes live.</p>
            <div className="mt-6 rounded-xl border border-border bg-surface p-5">
              <Textarea rows={4} value={prompt} onChange={(e) => setPrompt(e.target.value)} disabled={busy} />
              <div className="mt-3 flex flex-wrap gap-2">
                {PROMPTS.map((p, i) => (
                  <button key={i} type="button" onClick={() => setPrompt(p)} className="rounded-full border border-border px-3 py-1 text-xs text-text-2 hover:bg-surface-2 cursor-pointer" disabled={busy}>
                    {["Weekly briefing", "Report offer", "Webinar bar"][i]}
                  </button>
                ))}
              </div>
              {busy && (
                <div className="mt-4 rounded-lg bg-surface-2 p-3 text-sm text-text-2">
                  <div className="mb-1 flex items-center gap-2 font-medium text-text"><Sparkles className="size-4 text-accent" /> Designing…</div>
                  <p className="whitespace-pre-wrap">{streamText || "Thinking about layout, copy and your brand…"}</p>
                </div>
              )}
            </div>
            <Notice tone="info" className="mt-4">SMS consent language and the subscribe checkbox are added automatically and can&apos;t be removed by AI.</Notice>
            <div className="mt-6 flex flex-wrap justify-between gap-2">
              <Button variant="ghost" onClick={() => setStep(3)} disabled={busy}>Back</Button>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    const r = await createFromTemplateAction(slug, { template: "two_step", newsletterId: nl?.id });
                    await completeOnboardingAction(slug);
                    if (r.ok) router.push(`/app/${slug}/builder/${r.data.id}`);
                    else {
                      setBusy(false);
                      toast.error(r.error);
                    }
                  }}
                >
                  Start from a template
                </Button>
                <Button
                  disabled={busy || !prompt.trim()}
                  onClick={async () => {
                    setBusy(true);
                    setStreamText("");
                    const r = await streamAi<{ id: string }>(`/api/w/${slug}/widgets/ai`, { prompt, newsletterId: nl?.id }, { onDelta: setStreamText });
                    await completeOnboardingAction(slug);
                    if (r.ok) router.push(`/app/${slug}/builder/${r.data.id}`);
                    else {
                      setBusy(false);
                      toast.error(r.error);
                    }
                  }}
                >
                  <Wand2 /> Generate with AI
                </Button>
              </div>
            </div>
            <p className="mt-6 text-center text-xs text-text-3">
              <Link href={`/app/${slug}`} onClick={() => void completeOnboardingAction(slug)} className="underline">Skip for now</Link>
            </p>
          </section>
        )}
      </div>
    </main>
  );
}
