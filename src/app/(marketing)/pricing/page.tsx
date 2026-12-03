import Link from "next/link";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Eyebrow, H2, Lead, Section } from "@/components/marketing/section";
import { PLANS } from "@/lib/billing/plans";
import { formatNumber } from "@/lib/format";

export const metadata = { title: "Pricing" };

export default function Pricing() {
  const s = PLANS.starter;
  const f = PLANS.free;
  return (
    <Section>
      <div className="text-center">
        <Eyebrow>Pricing</Eyebrow>
        <H2 className="mx-auto">Simple pricing. Carrier costs at cost.</H2>
        <Lead className="mx-auto">Build and preview for free. Go live for ${s.priceCents / 100}/month.</Lead>
      </div>
      <div className="mx-auto mt-12 grid max-w-4xl gap-6 md:grid-cols-2">
        {[
          { name: f.name, price: "$0", note: "forever", desc: f.description, cta: "Start designing", items: ["AI popup builder and live preview", "Hosted signup page drafts", `${formatNumber(f.aiGenerationsPerMonth)} AI generations / month`, `${f.maxSeats} seats`, "Demo mode with simulated SMS"] },
          { name: s.name, price: `$${s.priceCents / 100}`, note: `/month · ${s.trialDays}-day free trial`, desc: s.description, cta: "Start free trial", featured: true, items: ["Publish popups and signup pages", "Send issues and automations", `${s.maxNewsletters} newsletters · ${s.maxSeats} seats`, `${formatNumber(s.aiGenerationsPerMonth)} AI generations / month`, `${formatNumber(s.monthlyWidgetImpressions)} popup views / month`, "HubSpot sync and webhooks", "Consent records, suppression and data export"] },
        ].map((p) => (
          <div key={p.name} className={`rounded-2xl border p-8 ${p.featured ? "border-text bg-surface shadow-lg" : "border-border bg-surface"}`}>
            <div className="font-semibold">{p.name}</div>
            <div className="mt-4 flex items-baseline gap-1">
              <span className="text-4xl font-semibold tracking-tight">{p.price}</span>
              <span className="text-sm text-text-2">{p.note}</span>
            </div>
            <p className="mt-3 text-sm text-text-2">{p.desc}</p>
            <Button asChild className="mt-6 w-full" variant={p.featured ? "accent" : "secondary"}><Link href="/login">{p.cta}</Link></Button>
            <ul className="mt-6 space-y-2 text-sm">
              {p.items.map((i) => <li key={i} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-success" />{i}</li>)}
            </ul>
          </div>
        ))}
      </div>
      <div className="mx-auto mt-16 max-w-3xl space-y-6 text-sm">
        <h3 className="text-lg font-semibold">Questions</h3>
        {[
          ["What about SMS costs?", "During the beta you connect your own Twilio account, so Twilio bills you directly for messages and carrier registration fees. The app shows an estimate before every send and the actual cost afterwards."],
          ["Do I need to register my number?", "Yes. US carriers require A2P 10DLC brand and campaign registration for business texting. You do this in Twilio; the app reads your registration status and only enables live sending once it’s approved."],
          ["Which countries are supported?", "US mobile numbers only for now."],
          ["Can I import my existing list?", "You can import contacts for your CRM and segmentation, but imported people are never texted until they opt in themselves — for example through a signup page you share with them."],
          ["Can I cancel anytime?", "Yes. Your popups stop showing at the end of the billing period and you can export your subscribers and consent records."],
        ].map(([q, a]) => (
          <div key={q}>
            <div className="font-medium">{q}</div>
            <p className="mt-1 text-text-2">{a}</p>
          </div>
        ))}
      </div>
    </Section>
  );
}
