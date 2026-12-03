@AGENTS.md

# Working on Signal

Signal is a multi-tenant **SMS newsletter** tool for B2B, not a general SMS marketing platform. Email is captured only as contact/CRM data; the product never sends marketing email. Product name and copy: `src/lib/config/brand.ts` (never hard-code "Signal" elsewhere).

## Next.js 16 specifics (read node_modules/next/dist/docs before changing routing/caching)

- `cacheComponents` is on. Any page reading cookies, params, DB or the clock must render dynamic parts inside `<Suspense>` or have a `loading.tsx` in its segment, or navigation throws "Uncached data accessed outside of <Suspense>".
- Call `await io()` (from `next/cache`) before reading `Date.now()` / `new Date()` in server code.
- `src/proxy.ts` replaces middleware.
- `PageProps<"/route">` / `LayoutProps` types are generated: run `npx next typegen` after adding routes.

## Layout

- `src/lib/<domain>/` — server-side domain logic (raw SQL via `postgres`, zod validation). Pure helpers (SMS analysis, templates, targeting, widget schema/renderer) are client-safe and shared with the SDK.
- `src/server/actions/` — server actions. Wrap with `act()` and authorize with `ctx(slug, permission)`; return `ActionResult`.
- `src/app/api/` — route handlers: `public/*` (SDK + hosted pages, CORS + rate limits), `webhooks/*` (signature-verified), `cron/*` (`CRON_SECRET`), `w/[ws]/*` (authenticated).
- `sdk/` — website SDK source, bundled by `scripts/build-widget.ts` into `public/sdk/v1/` (keep `signal.js` under 20 KB gzipped).
- `supabase/migrations/` — schema, RLS and immutability triggers. Never edit an applied migration; add a new one.

## Rules

- Tenant isolation: every query filters by `workspace_id`. RLS backs this up for user-scoped access (`asUser`).
- Never log message bodies, phone numbers, emails or credentials; `src/lib/logger.ts` redacts known keys, but don't rely on it.
- Secrets go through `putSecret`/`getSecret` (AES-256-GCM, versioned keys). Never return a stored secret to the client.
- Website content, AI prompts and AI output are untrusted. AI may only produce a widget spec that passes `WidgetSpecSchema`; consent/disclosure nodes are rebuilt from server policy, never from AI output.
- User-supplied URLs are fetched only via `safeFetch` (`src/lib/net/safe-fetch.ts`).
- No cookies, fingerprinting or cross-site tracking in the SDK.
- Unfinished integrations are labeled "coming soon"; mocks are labeled as demo/mock in the UI.
- Do not add sends that bypass `src/lib/sms/eligibility.ts`, quiet hours, or the `FEATURE_LIVE_SMS` gate.
- Approval required before: provisioning paid infrastructure, creating billable provider resources, deploying publicly, using live customer data, or sending real SMS.

## Verify before committing

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

UI changes: run the app (`pnpm dev`, `pnpm db:seed`, sign in as demo@example.com) and check the page in a browser; `pnpm e2e` covers the main flows.
