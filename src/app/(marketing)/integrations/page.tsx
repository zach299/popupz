import { Badge } from "@/components/ui/badge";
import { Eyebrow, H2, Lead, Section } from "@/components/marketing/section";
import { CRM_CATALOG } from "@/lib/crm/types";

export const metadata = { title: "Integrations" };

export default function IntegrationsPage() {
  const items = [
    { name: "Twilio", status: "beta", description: "Bring your own Twilio account and A2P 10DLC–registered Messaging Service. Delivery receipts, replies and STOP handling are processed automatically." },
    ...CRM_CATALOG.map((c) => ({ name: c.name, status: c.status, description: c.description })),
  ];
  return (
    <Section>
      <Eyebrow>Integrations</Eyebrow>
      <H2>Works with the stack you have.</H2>
      <Lead>Subscribers, consent status and signup source flow to your CRM, so sales sees who opted in and why.</Lead>
      <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((i) => (
          <div key={i.name} className="rounded-2xl border border-border bg-surface p-6">
            <div className="flex items-center gap-2 font-semibold">
              {i.name}
              {i.status === "coming_soon" && <Badge>Coming soon</Badge>}
              {i.status === "beta" && <Badge tone="info">Beta</Badge>}
            </div>
            <p className="mt-2 text-sm leading-relaxed text-text-2">{i.description}</p>
          </div>
        ))}
      </div>
    </Section>
  );
}
