# Architecture

## Overview

```
 Visitor's browser                         Signal (Next.js 16 app)                       Providers
 ─────────────────                         ───────────────────────                       ─────────
 signal.js (loader) ──manifest──▶ /api/public/sites/{id}/manifest
   │ targeting, triggers, frequency
   └─ render.js (lazy, Shadow DOM)
        ├─ events ─────────────▶ /api/public/events
        └─ submit ─────────────▶ /api/public/submit ──▶ capture ──▶ jobs ──┐
 Hosted page /p/{ws}/{slug} ───▶ /api/public/pages/{submit,events}          │
                                                                          ▼
 Workspace UI /app/{ws} ──server actions──▶ src/lib/* ──▶ Postgres ◀── worker / cron ──▶ Twilio (BYO) / mock
                                                          (RLS, jobs)                   HubSpot / demo CRM
 Twilio ──▶ /api/webhooks/twilio/{inbound,status} (signature-verified)               outbound webhooks
 Stripe ──▶ /api/webhooks/stripe (signature-verified)                                 Anthropic (AI)
```

- **App**: Next.js 16 App Router, React 19, Tailwind v4. Server Components read data; mutations are server actions (`src/server/actions/*`) wrapped by `act()` which authenticates, authorizes (`ctx(slug, permission)`), validates (zod) and maps errors to `ActionResult`.
- **Database**: Postgres (Supabase-compatible). Raw SQL via `postgres`. Migrations in `supabase/migrations` apply with `pnpm db:migrate` or `supabase db push`.
- **Auth**: Supabase Auth (magic link / Google) when configured; an HMAC-signed dev session cookie otherwise (disabled when `NODE_ENV=production`). `src/proxy.ts` refreshes Supabase sessions.
- **Jobs**: durable Postgres queue (`jobs` table, `FOR UPDATE SKIP LOCKED`, retries with backoff, idempotency keys). Run by `pnpm worker` or the `/api/cron/jobs` endpoint (Bearer `CRON_SECRET`). Job types: `sms.deliver`, `sms.send_confirmation`, `sms.mock_status`, `campaigns.dispatch`, `campaigns.refresh_status`, `automations.trigger`, `automations.run_step`, `crm.sync_subscriber`, `webhooks.dispatch`, `webhooks.deliver`.

## Multi-tenancy and authorization

- Every tenant row has `workspace_id`; every server query filters on it.
- Roles: owner, admin, member, plus a per-member `can_send_campaigns` flag (sending is restricted separately from editing). Permissions are checked by `can(membership, permission)` (`src/lib/workspace/access.ts`).
- Row-level security (`20261203000200_row_level_security.sql`) restricts the `authenticated` role to rows in workspaces the user belongs to. Server code that acts on behalf of a user can run inside `asUser()` (sets JWT claims + role), and the integration tests verify cross-tenant reads return nothing.
- Platform-only tables (`app_secrets`, `jobs`, `rate_limits`, `stripe_events`, `platform_admins`) have no user policies.
- Platform admins: `platform_admins` table or `PLATFORM_ADMIN_EMAILS`. `/admin` returns 404 to everyone else; admin actions are audited.

## Widget pipeline

1. **Spec**: `src/lib/widget/schema.ts` defines `WidgetSpecSchema` — steps of typed nodes (heading, text, image, input, sms_consent, email_consent, disclosure, submit, …), theme, layout, targeting, trigger, frequency. No HTML, no scripts, no event handlers; URLs are validated.
2. **Policy**: `applyPolicy()` (`src/lib/widget/policy.ts`) runs on every save. It rebuilds consent and disclosure nodes from the workspace/newsletter consent configuration, forces the SMS checkbox to be separate and unchecked, and guarantees required fields.
3. **AI**: the designer (`src/lib/ai/*`) receives the brand profile and current spec, returns a JSON patch/spec, which must pass the schema and policy. AI never authors consent text. Output streams to the builder via SSE.
4. **Versions**: `widget_versions` rows are immutable once published (trigger). Publish points `widgets.active_version_id` at a version; rollback re-points it.
5. **Rendering**: one renderer (`src/lib/widget/renderer`) is used by the builder preview, hosted pages and the SDK, inside a Shadow DOM.
6. **SDK**: `sdk/loader.ts` → `public/sdk/v1/signal.js`. Fetches the site manifest (published specs only), evaluates targeting (path, device, UTM, referrer, new/returning), triggers (delay, scroll, exit intent with mobile fallback, click), frequency caps and conflicts, then lazy-loads `render.js`. Storage is first-party `localStorage` (configurable to session/none); no cookies.

## Capture and consent

`captureSubmission()` (`src/lib/audience/capture.ts`):

- Rejects drafts and unpublished widgets; checks the browser `Origin` against the widget's registered site domain (hosted pages are first-party); honeypot and minimum fill time; rate limits per IP hash and per widget.
- Normalizes phone (E.164 via libphonenumber) and email; upserts the subscriber per workspace.
- Writes an append-only `consent_events` row with the exact disclosure text, checkbox label, widget version, page URL (query string scrubbed of PII), IP hash and user agent. Updates/deletes are rejected by trigger.
- Respects the suppression list (hashed identifiers); a suppressed number never becomes subscribed through capture.
- Double opt-in: queues a confirmation text; the subscriber stays `pending` until they reply Y/YES.

## Sending

- `audienceBreakdown()` classifies each subscriber of a newsletter (+ optional segment/filters) as eligible or a specific skip reason (pending, unsubscribed, no_phone, unsupported_country, suppressed).
- `scheduleCampaign()` requires the confirmed recipient count to equal the live eligible count, an approved sender, an active subscription and an unpaused workspace.
- `dispatchCampaign()` re-evaluates eligibility at send time, renders each message (merge fields, tracked short links, compliance footer), and queues `sms.deliver` jobs paced per sender and deferred to the recipient's quiet-hours window (08:00–21:00 local, clamped).
- `sms.deliver` re-checks suppression immediately before calling the provider. Ambiguous provider failures are not retried blindly (to avoid duplicates).
- Status callbacks update messages; usage is recorded once per message in `usage_ledger`.
- Inbound: STOP-family keywords and free-form opt-outs suppress across all newsletters and cancel queued messages and automation runs; Y/YES confirms pending subscriptions; START restores. Keyword replies (STOP/START/HELP confirmations) are left to Twilio's opt-out management so readers never get duplicates. Inbound messages never create subscribers.

## Security model (summary)

- Secrets: AES-256-GCM with versioned keys (`src/lib/crypto.ts`), stored in `app_secrets`, never sent to the client. `pnpm secrets:rotate` re-encrypts.
- Outbound fetches of user-supplied URLs use `safeFetch` (public IPs only, pinned DNS, re-validated redirects, size/time caps).
- Webhooks in: Twilio `X-Twilio-Signature` (per BYO account auth token), Stripe signature. Webhooks out: `X-Signal-Signature: t=…,v1=HMAC-SHA256(secret, "t.body")`.
- Logging scrubs emails, phones and credential-looking keys; message bodies are not logged.
- Public endpoints: CORS is open (the SDK runs on customer sites), but submissions are checked against the widget's registered domain, rate-limited and size-limited. Origin checks are abuse mitigation, not authentication.
- Audit log for sensitive actions (publish, send, sender/integration changes, erasure, admin actions).
