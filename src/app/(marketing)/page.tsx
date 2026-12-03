import Link from "next/link";
import { ArrowRight, Check, FileText, MessageSquareText, MousePointerClick, ShieldCheck, Sparkles, Workflow } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Eyebrow, H2, Lead, Section } from "@/components/marketing/section";
import { brand } from "@/lib/config/brand";
import { PLANS } from "@/lib/billing/plans";

export default function Home() {
  return (
    <>
      <Section className="grid items-center gap-14 pt-16 pb-24 lg:grid-cols-[1.1fr_1fr]">
        <div>
          <Eyebrow>SMS newsletters for B2B</Eyebrow>
          <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-6xl">Your newsletter, in the one inbox people still read.</h1>
          <p className="mt-6 max-w-xl text-lg text-text-2 text-pretty">
            {brand.name} helps B2B teams grow a short-form SMS newsletter: AI-built signup popups for your site, hosted pages with QR codes for events, consent records you can prove, and issues that are a few lines long — not a blast.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg" variant="accent"><Link href="/login">Start free <ArrowRight /></Link></Button>
            <Button asChild size="lg" variant="secondary"><Link href="/features">See how it works</Link></Button>
          </div>
          <p className="mt-4 text-sm text-text-3">Free to design and preview. ${PLANS.starter.priceCents / 100}/month to go live, with a {PLANS.starter.trialDays}-day trial.</p>
        </div>
        <HeroVisual />
      </Section>

      <div className="border-y border-border bg-surface">
        <Section className="py-16">
          <div className="grid gap-10 md:grid-cols-3">
            {[
              ["1", "Design the signup", "Describe the popup you want. AI builds it in your brand; you refine it in a visual builder and publish when it looks right."],
              ["2", "Collect real consent", "Separate, unchecked SMS consent with the exact disclosure stored on every signup. Optional reply-Y confirmation stops typos and fake numbers."],
              ["3", "Send short issues", "Write a few lines and a link. See exactly who gets it, what it costs and how it reads on a phone before anything goes out."],
            ].map(([n, t, d]) => (
              <div key={n}>
                <div className="flex size-8 items-center justify-center rounded-full bg-text text-sm font-semibold text-white">{n}</div>
                <h3 className="mt-4 font-semibold">{t}</h3>
                <p className="mt-2 text-sm leading-relaxed text-text-2">{d}</p>
              </div>
            ))}
          </div>
        </Section>
      </div>

      <Section>
        <Eyebrow>What&apos;s included</Eyebrow>
        <H2>Everything between “interested reader” and “subscriber you can text.”</H2>
        <div className="mt-12 grid gap-px overflow-hidden rounded-2xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
          {[
            [Sparkles, "AI popup builder", "Chat-based design with a live preview. AI edits a validated design schema — it can’t inject scripts or touch consent language."],
            [MousePointerClick, "Website popups", "Modals, slide-ins, bars, inline forms. Page, device, UTM and referrer targeting; exit intent with a real mobile fallback."],
            [FileText, "Hosted signup pages", "A link and a QR code for conference booths, webinar slides, LinkedIn posts and email signatures. No website changes."],
            [MessageSquareText, "Issues", "Merge fields, segment counting, link tracking that filters out preview bots, quiet hours in each reader’s time zone."],
            [Workflow, "Automations", "Welcome series, report delivery and event reminders that stop the moment someone replies STOP."],
            [ShieldCheck, "Consent you can prove", "Append-only records of what each person saw and agreed to, STOP/HELP handling, suppression lists and data erasure."],
          ].map(([Icon, t, d]) => {
            const I = Icon as typeof Sparkles;
            return (
              <div key={t as string} className="bg-surface p-6">
                <I className="size-5 text-accent" />
                <h3 className="mt-4 font-semibold">{t as string}</h3>
                <p className="mt-2 text-sm leading-relaxed text-text-2">{d as string}</p>
              </div>
            );
          })}
        </div>
        <div className="mt-8"><Link href="/features" className="inline-flex items-center gap-1 text-sm font-medium hover:underline">All features <ArrowRight className="size-4" /></Link></div>
      </Section>

      <div className="bg-text text-white">
        <Section className="grid gap-12 lg:grid-cols-2">
          <div>
            <div className="mb-3 text-xs font-semibold tracking-[0.14em] text-accent uppercase">Built to stay deliverable</div>
            <h2 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">Guardrails that protect your number — and your readers.</h2>
            <p className="mt-4 text-lg text-white/70">Carriers filter senders that skip the basics. {brand.name} makes the right thing the default, and makes the wrong thing hard.</p>
          </div>
          <ul className="space-y-3 text-[15px]">
            {[
              "SMS consent is always a separate, unchecked box — never required to get your content",
              "Imported contacts are never texted until they opt in themselves",
              "STOP, UNSUBSCRIBE, CANCEL and similar keywords are honored immediately, across every newsletter",
              "Issues wait for each reader’s daytime window — never before 8am or after 9pm their time",
              "You confirm the exact recipient count before every send",
              "Spam-trigger, link-shortener and length checks before you hit send",
              "Live sending requires a registered A2P 10DLC sender",
            ].map((t) => (
              <li key={t} className="flex gap-3"><Check className="mt-0.5 size-5 shrink-0 text-accent" />{t}</li>
            ))}
          </ul>
        </Section>
      </div>

      <Section className="text-center">
        <H2 className="mx-auto">Start with a popup. Send your first issue this week.</H2>
        <Lead className="mx-auto">Design and preview for free. Connect your own Twilio account when you&apos;re ready to send.</Lead>
        <div className="mt-8 flex justify-center gap-3">
          <Button asChild size="lg" variant="accent"><Link href="/login">Start free</Link></Button>
          <Button asChild size="lg" variant="secondary"><Link href="/pricing">Pricing</Link></Button>
        </div>
      </Section>
    </>
  );
}

/** Illustrative product visual built from HTML (no screenshots of real customers or data). */
function HeroVisual() {
  return (
    <div className="relative mx-auto mb-28 w-full max-w-md" aria-hidden>
      <div className="rounded-2xl border border-border bg-surface p-6 shadow-xl">
        <div className="mb-4 h-1.5 w-1/2 rounded-full bg-text" />
        <div className="text-2xl font-semibold tracking-tight">The 3-minute pipeline briefing.</div>
        <p className="mt-2 text-sm text-text-2">One number, one chart, one link. Twice a month, by text.</p>
        <div className="mt-5 space-y-2.5">
          <div className="rounded-lg border border-border px-3 py-2.5 text-sm text-text-3">you@company.com</div>
          <div className="rounded-lg border border-border px-3 py-2.5 text-sm text-text-3">(555) 555-0142</div>
          <div className="flex gap-2 text-[11px] leading-snug text-text-3">
            <span className="mt-0.5 size-3.5 shrink-0 rounded border border-border-strong" />
            Yes, text me the briefing. Up to 2 msgs/month. Msg &amp; data rates may apply. Reply STOP to cancel.
          </div>
          <div className="rounded-lg bg-text py-2.5 text-center text-sm font-semibold text-white">Subscribe</div>
        </div>
      </div>
      <div className="absolute -right-4 -bottom-36 w-60 rotate-2 rounded-[1.8rem] border-[7px] border-text bg-white p-3 shadow-2xl sm:-right-10">
        <div className="max-w-[90%] rounded-2xl rounded-bl-md bg-[#e9e9eb] px-3 py-2 text-[12.5px] leading-snug text-black">
          Northwind: Median B2B pipeline velocity fell 9% in Q3. The 3 teams that grew it all did one thing → nw.example/q3
          <br />Reply STOP to opt out.
        </div>
        <div className="mt-1 pl-1 text-[9px] text-text-3">Example issue · fictional company</div>
      </div>
    </div>
  );
}
