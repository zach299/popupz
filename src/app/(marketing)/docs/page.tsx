import Link from "next/link";
import { Prose } from "@/components/marketing/section";
import { brand } from "@/lib/config/brand";

export const metadata = { title: "Docs" };

const g = brand.sdkGlobal;
const p = brand.crmPropertyPrefix;

export default function Docs() {
  return (
    <Prose>
      <h1>Documentation</h1>
      <p>Everything you need to install popups, send issues and connect your tools.</p>

      <h2>Install on your website</h2>
      <p>Copy the snippet from <strong>Settings → Website</strong> in the app and paste it before the closing <code>&lt;/head&gt;</code> tag on every page. It looks like this:</p>
      <pre><code>{`<script async src="https://YOUR-APP-DOMAIN/sdk/v1/signal.js" data-site="YOUR_SITE_ID"></script>`}</code></pre>
      <p>Then click <strong>Check for snippet</strong> to verify, or add the DNS TXT record shown there. Popups only appear on verified domains.</p>
      <p>Optional attribute: <code>data-storage=&quot;local&quot; | &quot;session&quot; | &quot;none&quot;</code> controls where frequency history is kept. All storage is first-party on your domain. With <code>none</code>, frequency caps only apply within a page view.</p>

      <h2>JavaScript API</h2>
      <pre><code>{`window.${g}.open("POPUP_ID")   // show a popup now (e.g. with the "Only via ${g}.open()" trigger)
window.${g}.close()            // close any open popup
window.${g}.setStorage("none") // e.g. after a visitor declines non-essential storage in your consent banner`}</code></pre>
      <p>For click triggers, add <code>data-signal-open=&quot;name&quot;</code> to any element, or use an <code>#id</code> / <code>.class</code> selector.</p>

      <h2>Signup pages</h2>
      <p>Hosted pages live at <code>/p/your-workspace/page-name</code>. Download the QR code from <strong>Signup pages</strong>; it adds <code>utm_source=qr</code> so offline signups are attributed.</p>

      <h2>SMS sending</h2>
      <ul>
        <li>Connect your own Twilio account (Account SID, Auth Token and a Messaging Service SID) under <strong>Settings → SMS sender</strong>.</li>
        <li>Your Messaging Service needs an approved A2P 10DLC campaign. Point its incoming-message webhook and status callback to the URLs shown on that page.</li>
        <li>Until live sending is enabled you can send tests to verified team phones.</li>
        <li>US numbers only. Messages are held to each subscriber&apos;s daytime window.</li>
      </ul>

      <h2>HubSpot</h2>
      <p>Create a private app with contact read/write and schema read/write scopes, then paste its token under <strong>Integrations</strong>. Contacts are matched by email. These properties are created in a property group named {brand.name}:</p>
      <ul>
        {["sms_status", "newsletters", "signup_source", "first_popup", "utm_source", "utm_campaign", "sms_consent_at", "last_clicked_at"].map((k) => <li key={k}><code>{p}_{k}</code></li>)}
      </ul>
      <p>Existing values are never overwritten with blanks. Subscribers without an email are marked “needs review” instead of creating duplicates.</p>

      <h2>Webhooks</h2>
      <p>Each delivery is a JSON <code>POST</code> with an <code>x-signal-signature</code> header of the form <code>t=TIMESTAMP,v1=SIGNATURE</code>, where the signature is the hex HMAC-SHA256 of <code>TIMESTAMP.RAW_BODY</code> using your endpoint secret. Verify it and reject timestamps older than five minutes:</p>
      <pre><code>{`import crypto from "node:crypto";

function verify(rawBody, header, secret) {
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  if (Math.abs(Date.now() / 1000 - Number(parts.t)) > 300) return false;
  const expected = crypto.createHmac("sha256", secret).update(\`\${parts.t}.\${rawBody}\`).digest("hex");
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(parts.v1 ?? ""));
}`}</code></pre>
      <p>Failed deliveries are retried with exponential backoff. Payloads never include message bodies.</p>

      <h2>Need help?</h2>
      <p>Email <a href={`mailto:${brand.supportEmail}`}>{brand.supportEmail}</a> or <Link href="/login">sign in</Link> to get started.</p>
    </Prose>
  );
}
