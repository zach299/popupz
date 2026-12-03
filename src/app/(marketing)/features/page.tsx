import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Eyebrow, H2, Lead, Section } from "@/components/marketing/section";

export const metadata = { title: "Features" };

const GROUPS: { title: string; lead: string; items: [string, string][] }[] = [
  {
    title: "Grow the list",
    lead: "Signup experiences that look like your brand and respect your visitors.",
    items: [
      ["AI builder with live preview", "Describe a popup in plain English, then refine it by chat or by hand. Every edit is a new version; publish, roll back or restore any time."],
      ["Every format", "Modal, slide-in, full screen, top and bottom bars, floating button and inline embeds — rendered in a Shadow DOM so your site’s CSS can’t break them (and theirs can’t break yours)."],
      ["Two-step forms", "Ask for an email first, then offer SMS as an optional second step. People who skip SMS still become contacts."],
      ["Targeting & triggers", "Pages, devices, new vs. returning, UTM, referrer and traffic source. Delay, scroll, exit intent, click and page-view triggers with frequency caps."],
      ["Hosted pages & QR codes", "A signup page at its own URL with a downloadable QR code, tagged so you can see which booth or slide it came from."],
      ["Lightweight install", "One async script tag, about 4 KB gzipped. First-party storage only; no cross-site tracking or fingerprinting."],
    ],
  },
  {
    title: "Send the newsletter",
    lead: "Short issues people actually want on their phone.",
    items: [
      ["Composer with phone preview", "Merge fields with fallbacks, live segment and encoding counter, smart-quote detection and AI rewrite suggestions."],
      ["Know before you send", "Exact eligible recipient count with reasons for exclusions, estimated cost, and checks for spam phrases and link shorteners."],
      ["Quiet hours by recipient", "Messages wait for each person’s daytime window in their own time zone."],
      ["Click tracking that’s honest", "Tracked links filter out link-preview bots and security scanners, so click counts reflect people."],
      ["Automations", "Welcome series, report delivery and event reminders, triggered by confirmed signups."],
      ["Test sends", "Send drafts to verified team phones before anyone else sees them."],
    ],
  },
  {
    title: "Stay compliant",
    lead: "Consent and opt-out handling built in, not bolted on.",
    items: [
      ["Proof of consent", "Each signup stores the disclosure text, checkbox label, page, time and form version — append-only, viewable per subscriber."],
      ["Double opt-in", "Optionally require a reply of Y before someone receives issues."],
      ["STOP & HELP", "Opt-out keywords are processed instantly and suppress the number across all your newsletters."],
      ["Registered senders only", "Live sending requires an approved A2P 10DLC campaign, plus a platform review."],
      ["Guardrails", "Daily volume limits and automatic pausing if opt-outs or failures spike."],
      ["Data rights", "Export subscribers and consent history; erase a person’s data while keeping a hashed suppression record."],
    ],
  },
];

export default function Features() {
  return (
    <>
      <Section className="pb-8">
        <Eyebrow>Features</Eyebrow>
        <H2>An SMS newsletter, end to end.</H2>
        <Lead>From the first popup to the hundredth issue.</Lead>
      </Section>
      {GROUPS.map((g) => (
        <Section key={g.title} className="border-t border-border py-14">
          <div className="grid gap-10 lg:grid-cols-[280px_1fr]">
            <div>
              <h3 className="text-xl font-semibold">{g.title}</h3>
              <p className="mt-2 text-sm text-text-2">{g.lead}</p>
            </div>
            <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
              {g.items.map(([t, d]) => (
                <div key={t}>
                  <div className="font-medium">{t}</div>
                  <p className="mt-1 text-sm leading-relaxed text-text-2">{d}</p>
                </div>
              ))}
            </div>
          </div>
        </Section>
      ))}
      <Section className="text-center">
        <Button asChild size="lg" variant="accent"><Link href="/login">Start free</Link></Button>
      </Section>
    </>
  );
}
