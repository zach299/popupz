# Progress

_Last updated: 2026-12-03._

**Positioning:** an SMS newsletter tool for B2B. Campaigns are called "Issues". Email is collected as contact/CRM data only and is never sent.

## Verification status

| Check | Result |
| --- | --- |
| `pnpm lint` | Clean: 0 errors, 0 warnings |
| `pnpm typecheck` | Clean |
| `pnpm test` (Vitest) | 47 tests passing across 4 files, unit and integration, against real Postgres |
| `pnpm build` | Succeeds: 48 routes, Cache Components enabled |
| `pnpm e2e` (Playwright) | 5 tests passing in mock mode |
| SDK size (gzipped) | `signal.js` 4.1 KB (20 KB budget), `render.js` 8.3 KB, loaded lazily |
| Manual browser pass | Every workspace page, the builder (AI edit, autosave, versions), hosted pages, admin and marketing pages, with no console errors |

The unit tests cover:

- SMS segment counting (GSM-7 and UCS-2 boundaries);
- phone and email normalization;
- page, traffic, device and visitor targeting;
- conflict resolution and frequency caps;
- widget schema safety: no `javascript:` URLs, arbitrary CSS, unknown nodes or non-https images;
- consent policy: removed or AI-reworded consent is restored.

The integration tests run against Postgres and cover:

- tenant isolation (RLS);
- immutability of consent events and published versions;
- publish and rollback;
- free-preview restrictions;
- double opt-in, STOP and suppression;
- an opt-out landing between scheduling and delivery;
- recipient-count confirmation;
- quiet hours;
- usage metering;
- duplicate delivery receipts and cancel;
- CRM sync retries and phone-only review (demo CRM).

There are no automated tests yet for outbound webhook signing or the SSRF guard. Both are listed under known gaps.

The e2e tests cover:

- marketing and legal placeholder pages;
- onboarding through to the builder;
- the seeded issue report;
- the typed-count send gate (mock provider);
- hosted signup page capture with an unchecked consent box.

## Built

- **Foundation**
  - Schema with RLS, immutability triggers and a durable job queue.
  - Versioned secret encryption and `pnpm secrets:rotate`.
  - SSRF-safe fetch, structured logging with PII scrubbing, audit log.
- **Onboarding:** workspace, brand discovery, newsletter, first popup (AI or template).
- **Builder:** chat-driven AI design (mock without a key), live Shadow-DOM preview, content/style/targeting/trigger/consent tabs, versions, publish, rollback.
- **Website SDK:**
  - Loader and lazy renderer.
  - Targeting, triggers (exit intent with a mobile fallback) and frequency.
  - No cookies.
- **Hosted signup pages:** QR codes and editable slugs.
- **Subscribers:**
  - Filters and saved segments.
  - CSV import with a consent attestation (imports never make contacts textable).
  - Export, detail page, unsubscribe, erasure.
- **Issues:**
  - Composer: merge fields, segment counter, AI writer, link tracking/UTM, test send.
  - Review: estimate, flags, typed recipient count.
  - Report: delivery, skip reasons, human clicks.
- **Delivery:**
  - Twilio adapter (BYO, beta) and mock provider.
  - Pacing, quiet hours, status callbacks, inbound keyword handling.
  - `FEATURE_LIVE_SMS` release gate.
- **Automations:** welcome series, report delivery, event reminder templates.
- **Integrations:**
  - HubSpot (private app token), Demo CRM, signed outbound webhooks.
  - Others marked "coming soon".
- **Billing:** Stripe Checkout/Portal and webhooks, Preview and Starter ($39) plans, usage ledger.
- **Platform admin:** health, workspaces, pause sending, trials, limits, sender overrides, feature flags.
- **Marketing site:**
  - Home, features, use cases, pricing, integrations, docs.
  - Placeholder legal pages, clearly marked.
- **Demo:** `pnpm db:seed` creates a fictional, `is_demo` workspace that uses only the mock provider.

## Known gaps / next steps

- **Not production-ready.** See [launch-checklist.md](launch-checklist.md).
- **Legal pages** are placeholders that need counsel.
- **Twilio API details** were checked against the official Node helper library's source, because twilio.com wasn't reachable from the build environment. Re-verify before live use.
  - No real Twilio, Stripe, HubSpot or Anthropic calls have been made.
  - Every adapter has been exercised only through mocks and tests.
- **HubSpot** connects with a private app token. OAuth (a public app) is not built.
- **No data-retention purge jobs** yet. The retention periods still need to be decided.
- **US numbers only.**
- **Accessibility:** the widget renderer has labels and focus handling, but no formal audit has been done.
- **Analytics** are aggregate, per workspace and widget. There are no A/B tests yet.
- **No load testing** has been done.
- **Test gaps:** no automated tests yet for outbound webhook signing, the SSRF guard, Stripe webhook handling or CSV import.
