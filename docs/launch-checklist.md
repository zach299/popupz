# Launch checklist

Nothing in this list has been done. Items marked 💳 create billable resources. Items marked 🔒 have regulatory or legal consequences. Each of those needs **explicit approval** before anyone does it.

## Legal and compliance

- [ ] 🔒 Counsel reviews and replaces `/privacy`, `/terms` and `/sms-terms`. Each currently shows a placeholder notice.
- [ ] 🔒 Counsel signs off on the consent disclosure template, the confirmation and welcome message defaults, and HELP text.
- [ ] 🔒 Publish a DPA and a subprocessor list.
- [ ] 🔒 Write customer guidance for A2P 10DLC registration in their own Twilio account.
- [ ] Decide data-retention periods, then implement purge jobs.

## Infrastructure (💳, needs approval)

- [ ] 💳 Production Postgres (for example Supabase) with backups and point-in-time recovery. Run `pnpm db:migrate` (or `supabase db push`).
- [ ] 💳 Hosting for the Next.js app.
- [ ] 💳 A long-running worker (`pnpm worker`), or a scheduler calling `/api/cron/jobs` every minute with `Authorization: Bearer $CRON_SECRET`.
- [ ] 💳 A CDN for `/sdk/v1/*`. Set `WIDGET_CDN_URL` and long cache headers.
- [ ] Custom domains:
  - the app;
  - the signup page domain (`SIGNUP_PAGE_BASE_URL`);
  - TLS for both.
- [ ] Error monitoring and log drain, with PII scrubbing kept on.
- [ ] Uptime checks for the public endpoints and the Twilio webhooks.

## Configuration

- [ ] Generate fresh `APP_ENCRYPTION_KEY` and `SESSION_SECRET` values, and store them in the host's secret manager.
- [ ] `ALLOW_DEV_AUTH` unset. It is ignored in production anyway.
- [ ] `SIGNAL_MOCK_MODE` unset.
- [ ] Supabase Auth:
  - magic-link email provider;
  - Google OAuth;
  - redirect URLs.
- [ ] 💳 Stripe:
  - create the Starter product and price ($39/month);
  - set `STRIPE_*`;
  - register the webhook at `/api/webhooks/stripe`;
  - configure the Customer Portal.
- [ ] 💳 Anthropic API key with spend limits. Set `AI_MODEL` and `AI_EFFORT`.
- [ ] `PLATFORM_ADMIN_EMAILS`, or rows in `platform_admins`.
- [ ] 🔒 `FEATURE_LIVE_SMS=true` only after a supervised live test, approved explicitly, to an internal number on a registered sender.

## Verification

- [ ] `pnpm lint && pnpm typecheck && pnpm test && pnpm build` green in CI.
- [ ] `pnpm e2e` green against a staging deployment in mock mode.
- [ ] Security review:
  - RLS policies;
  - public endpoints;
  - SSRF guard;
  - webhook verification;
  - secret handling;
  - dependency audit.
- [ ] Load test the manifest, events and submit endpoints, and the job worker at the target send volume.
- [ ] Re-verify the Twilio API details against current Twilio docs. They were checked against the official Node library source because twilio.com was unreachable during development.
- [ ] 🔒 With approval, a live end-to-end test:
  1. BYO Twilio sender;
  2. opt in;
  3. confirm;
  4. issue to one internal number;
  5. STOP;
  6. verify suppression.
- [ ] Accessibility pass on the widget renderer (keyboard, focus trap, screen reader labels) and the app.
- [ ] Remove or keep the demo seed out of production. `pnpm db:seed` refuses to run when `NODE_ENV=production`.

## Go-to-market

- [ ] Replace illustrative marketing content with real screenshots, once there is real (consented) data to show. Never use fabricated testimonials or metrics.
- [ ] Support inbox (`NEXT_PUBLIC_SUPPORT_EMAIL`) and status page.
