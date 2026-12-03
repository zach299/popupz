import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Eyebrow, H2, Lead, Section } from "@/components/marketing/section";

export const metadata = { title: "Use cases" };

const CASES = [
  ["Research & benchmark newsletters", "Publish a quarterly report? Offer it by text, then send a two-line takeaway and a link each time new data lands.", "Two-step popup on the report page · automation that texts the PDF link on confirmation"],
  ["Executive dinners & events", "Hand out a QR code at the door. Attendees get the agenda, a reminder an hour before, and the follow-up — without another email.", "Hosted signup page with QR · event reminder automation"],
  ["Webinars", "Reminder texts get people to show up. Send the replay link afterwards to everyone who registered.", "Slide-in on the registration page · reminder automation"],
  ["Founder or analyst notes", "A short personal note to your best customers and prospects, a couple of times a month.", "Inline form on your blog · issues with merge fields"],
  ["Community & customer updates", "Release notes, office hours and community events, for the people who asked to hear about them.", "Floating button on docs · segment by company or tag"],
];

export default function UseCases() {
  return (
    <>
      <Section className="pb-8">
        <Eyebrow>Use cases</Eyebrow>
        <H2>Short, useful, and asked for.</H2>
        <Lead>SMS works when every message earns its place. These are the formats B2B teams use it for.</Lead>
      </Section>
      <Section className="pt-4">
        <div className="grid gap-4 md:grid-cols-2">
          {CASES.map(([t, d, how]) => (
            <div key={t} className="rounded-2xl border border-border bg-surface p-6">
              <h3 className="font-semibold">{t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-text-2">{d}</p>
              <p className="mt-4 text-xs text-text-3">{how}</p>
            </div>
          ))}
        </div>
        <div className="mt-12 text-center"><Button asChild size="lg" variant="accent"><Link href="/login">Start free</Link></Button></div>
      </Section>
    </>
  );
}
