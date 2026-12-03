import { LegalNotice, Prose } from "@/components/marketing/section";
import { brand } from "@/lib/config/brand";

export const metadata = { title: "Terms of service" };

export default function Terms() {
  return (
    <Prose>
      <h1>Terms of service</h1>
      <LegalNotice />
      <h2>Acceptable use</h2>
      <p>You may only send messages to people who gave you prior express written consent to receive them. You must honor opt-out requests, identify your business in messages, and comply with the TCPA, CTIA guidelines, carrier requirements and all applicable laws. You may not use {brand.name} for purchased, rented or scraped lists; for prohibited content (including SHAFT content, high-risk financial offers, or phishing); or to circumvent carrier filtering.</p>
      <h2>Your SMS provider</h2>
      <p>During the beta you send through your own Twilio account and are responsible for your Twilio agreement, registration (A2P 10DLC) and charges. We may suspend sending at any time to protect deliverability or recipients.</p>
      <h2>Fees</h2>
      <p>[Subscription fees, trials, renewals, refunds and taxes to be completed.]</p>
      <h2>Data</h2>
      <p>You own your content and subscriber data. [Data processing terms to be completed.]</p>
      <h2>Disclaimers and limitation of liability</h2>
      <p>[To be completed by counsel.]</p>
      <h2>Contact</h2>
      <p>{brand.supportEmail}</p>
    </Prose>
  );
}
