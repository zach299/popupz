# Integrations

Every external integration sits behind an interface with a clearly labeled mock, so the whole product runs locally with `SIGNAL_MOCK_MODE=true` and no credentials.

## Twilio (BYO account, beta)

Code: `src/lib/sms/twilio.ts` (adapter), `src/lib/sms/provider.ts` (interface), `src/lib/sms/mock.ts` (mock), `src/lib/sms/setup.ts`, `src/lib/sms/webhook.ts`.

- Endpoints and webhook signing were checked against the official `twilio` Node helper library source (the twilio.com docs site was not reachable from the build environment). Re-verify against current Twilio docs before launch.
- Customers connect their own account in **Settings → SMS** with an Account SID plus an Auth Token (or API Key SID + secret). Credentials are encrypted at rest and never returned to the browser.
- On connect, Signal reads the account's phone numbers / Messaging Services and their A2P 10DLC status. It does **not** buy numbers, create Messaging Services or submit registrations — those are billable/regulated actions the customer performs in Twilio.
- Webhooks to configure on the number or Messaging Service:
  - Incoming messages: `POST {APP_URL or TWILIO_WEBHOOK_BASE_URL}/api/webhooks/twilio/inbound`
  - Status callback: `POST …/api/webhooks/twilio/status` (also sent per message)
- Signatures are validated with the auth token of the account that owns the sender.
- **Release gate**: real Twilio sends require `FEATURE_LIVE_SMS=true` *and* an approved, enabled sender *and* an active subscription. Leave the flag off until live sending is explicitly approved.

## HubSpot

Code: `src/lib/crm/hubspot.ts`, `src/lib/crm/service.ts`.

- Connect with a HubSpot **private app access token** (Settings → Integrations). Scopes: `crm.objects.contacts.read`, `crm.objects.contacts.write`, `crm.schemas.contacts.read`, `crm.schemas.contacts.write`.
- On connect Signal creates a `signal_properties` group and these contact properties (prefix from `brand.crmPropertyPrefix`): `signal_sms_status`, `signal_newsletters`, `signal_signup_source`, `signal_first_popup`, `signal_utm_source`, `signal_utm_campaign`, `signal_sms_consent_at`, `signal_last_clicked_at`.
- Contacts are upserted by email (`/crm/v3/objects/contacts/batch/upsert`, `idProperty=email`). Phone-only subscribers are marked *needs review* rather than creating duplicates.
- Sync runs as `crm.sync_subscriber` jobs with retries; failures are visible per subscriber.
- OAuth (public app) and Salesforce, Pipedrive, Attio etc. are shown as **coming soon**.
- A **Demo CRM** (mock) can be connected to see the sync flow without HubSpot.

## Outbound webhooks

Code: `src/lib/webhooks/service.ts`.

- Events: `subscriber.created`, `subscriber.updated`, `subscriber.sms_subscribed`, `subscriber.sms_unsubscribed`, `popup.submitted`, `campaign.completed`.
- Delivery: JSON `POST`, via `safeFetch` (public addresses only), retried with backoff; delivery attempts are logged.
- Signature header: `X-Signal-Signature: t=<unix>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>`. The signing secret is shown once at creation. Verification example is on the public `/docs` page.

## Stripe

Code: `src/lib/billing/stripe.ts`, `src/app/api/webhooks/stripe/route.ts`, `src/lib/billing/plans.ts`.

- Plans: **Preview** (free: build and preview, no publishing or sending) and **Starter** ($39/month, 14-day trial). SMS carrier costs are billed by Twilio to the customer's own account; Signal records segment usage in `usage_ledger`.
- Requires `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_STARTER_PRICE_ID`. Create the product/price yourself (billable resource — requires approval). Without these, the billing page says billing isn't configured.
- Webhook events handled: `checkout.session.completed`, `customer.subscription.created|updated|deleted`, `invoice.payment_failed`. Events are de-duplicated in `stripe_events`.

## Anthropic (AI)

Code: `src/lib/ai/*`.

- Used for the popup designer (create/edit specs), brand-aware copy, and the issue writer. Model defaults to `claude-opus-5-5` (`AI_MODEL`), adaptive effort via `AI_EFFORT`.
- Without `ANTHROPIC_API_KEY` (or with `AI_PROVIDER=mock`) a deterministic mock designer is used and labeled in the UI.
- Prompts treat website content and user input as untrusted data. Output must pass `WidgetSpecSchema` and `applyPolicy`; consent text never comes from AI.
- Generations are metered per workspace against plan limits.

## Website SDK

```html
<script async src="https://YOUR_APP/sdk/v1/signal.js" data-site="site_xxxxxxxx"></script>
```

- Optional `data-storage="local" | "session" | "none"`.
- JS API: `window.Signal.open(widgetId)`, `window.Signal.close(widgetId?)`, `window.Signal.setStorage("local" | "session" | "none")` (e.g. from a cookie-consent banner). There is deliberately no identify/tracking API.
- Sizes (gzipped): `signal.js` ≈ 4.1 KB, `render.js` ≈ 8.3 KB (loaded only when a popup displays).
- Site verification (required before a popup goes live): the SDK has loaded from the domain, the homepage HTML contains the snippet (fetched via `safeFetch`), or a DNS TXT record `signal-site-verification=<token>`.
