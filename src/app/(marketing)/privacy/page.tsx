import { LegalNotice, Prose } from "@/components/marketing/section";
import { brand } from "@/lib/config/brand";

export const metadata = { title: "Privacy policy" };

export default function Privacy() {
  return (
    <Prose>
      <h1>Privacy policy</h1>
      <LegalNotice />
      <p>This page describes how {brand.name} (“we”) handles personal information. It distinguishes between our customers (businesses that use {brand.name}) and their subscribers and website visitors, for whom we act as a service provider/processor.</p>
      <h2>Information we process for customers</h2>
      <ul>
        <li>Account details: name, email, workspace and billing information (payments are processed by Stripe; we don&apos;t store card numbers).</li>
        <li>Content you create: popups, signup pages, newsletter issues and settings.</li>
        <li>Credentials you connect (e.g. Twilio, HubSpot), encrypted at rest.</li>
      </ul>
      <h2>Information we process on behalf of customers</h2>
      <ul>
        <li>Subscriber contact details submitted through forms (email, mobile number, name, company, job title).</li>
        <li>Consent evidence: the disclosure shown, checkbox label, page URL (without non-UTM query parameters), time and IP address.</li>
        <li>Message delivery status and link clicks.</li>
        <li>Website visitor events (popup views, dismissals) tied to a random first-party session identifier — no cross-site tracking or fingerprinting.</li>
      </ul>
      <h2>Subprocessors</h2>
      <p>[List of subprocessors to be completed — e.g. hosting, database, SMS provider (customer-connected Twilio), AI model provider, payment processor.]</p>
      <h2>Retention and deletion</h2>
      <p>[Retention periods to be completed.] Customers can export and erase subscriber data at any time. When a subscriber is erased we keep a one-way hash of their phone number so they are never texted again.</p>
      <h2>Your rights</h2>
      <p>[Rights and request procedures for applicable jurisdictions to be completed.] Subscribers should contact the business that collected their information; we will assist our customers with such requests.</p>
      <h2>Contact</h2>
      <p>{brand.supportEmail}</p>
    </Prose>
  );
}
