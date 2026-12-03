import { LegalNotice, Prose } from "@/components/marketing/section";
import { brand } from "@/lib/config/brand";

export const metadata = { title: "SMS terms" };

export default function SmsTerms() {
  return (
    <Prose>
      <h1>SMS terms (template)</h1>
      <LegalNotice />
      <p>Businesses using {brand.name} must publish their own SMS terms and link them from their signup forms (Settings → General). This template shows the information carriers typically expect.</p>
      <h2>Program description</h2>
      <p>[Company] sends a recurring SMS newsletter about [topic] to subscribers who opt in on our website, signup pages or at events.</p>
      <h2>Message frequency</h2>
      <p>Message frequency varies; up to [N] messages per month.</p>
      <h2>Cost</h2>
      <p>Message and data rates may apply.</p>
      <h2>Opt out and help</h2>
      <p>Reply STOP to cancel at any time. You&apos;ll receive one confirmation message and no further texts. Reply HELP for help, or contact [support email].</p>
      <h2>Consent</h2>
      <p>Consent to receive texts is not a condition of any purchase. Carriers are not liable for delayed or undelivered messages.</p>
      <h2>Privacy</h2>
      <p>See [link to privacy policy]. Mobile information is not shared with third parties or affiliates for their marketing purposes.</p>
    </Prose>
  );
}
