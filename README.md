# Signal

**Signal is an SMS newsletter tool for B2B teams.** It covers:

- AI-built signup popups and hosted signup pages, with QR codes.
- Consent records you can prove.
- Short newsletter issues sent through your own Twilio account.

The product name and its copy live in [`src/lib/config/brand.ts`](src/lib/config/brand.ts).

> **Status:** this is a working, tested codebase. It is **not** production-ready.
> Before launch you need professional legal review, A2P 10DLC registration and a
> security review. Real infrastructure also needs provisioning. See
> [docs/launch-checklist.md](docs/launch-checklist.md) and [docs/progress.md](docs/progress.md).

## What's in the box

| Area | Summary |
| --- | --- |
| Onboarding | Workspace, brand discovery from your website (SSRF-safe fetch), newsletter setup, first popup |
| Popup builder | Chat with AI on the left, live Shadow-DOM preview, and config tabs: content, style, targeting, trigger, consent, versions |
| Widget schema | Validated JSON (zod) rendered by one shared renderer. It contains no arbitrary JS or HTML, and consent language is locked |
| Versioning | Immutable published versions, drafts, autosave, publish and one-click rollback |
| Website SDK | `signal.js` loader (~4 KB gzipped) plus a lazy renderer (~8 KB gzipped). It uses Shadow DOM, and handles targeting, triggers and frequency. It sets no cookies and does no fingerprinting |
| Hosted signup pages | `/p/{workspace}/{page}` with a downloadable QR code, built with the same builder and renderer |
| Subscribers | SMS consent kept separate from everything else, append-only consent evidence, double opt-in (reply Y), suppression list, CSV import, export, erasure |
| Segments | Saved filters (status, tags, source, UTM, company, signup date) |
| Issues | Composer with merge fields, segment counter, link tracking with bot filtering, UTM, an AI writer, test sends, and a review step that requires you to type the recipient count |
| Delivery | Provider abstraction: BYO Twilio (beta) or a labeled mock. Quiet hours run 8am–9pm in the recipient's time zone. STOP/HELP and opt-out keywords are handled |
| Automations | Welcome series, report delivery, event reminders. A STOP ends every automation |
| Integrations | HubSpot (private app token), demo CRM, signed outbound webhooks. Salesforce and others are marked "coming soon" |
| Billing | Stripe Checkout and Billing Portal: a free preview plan, Starter at $39/month with a 14-day trial, and SMS usage tracked separately |
| Admin | Platform admin console with health, workspaces, pause sending, trials, limits and feature flags |
| Marketing | Home, features, use cases, pricing, integrations, docs, and placeholder legal pages |

## Quick start (local, everything mocked)

Requirements: Node 20+, pnpm, and Postgres 15+.

```bash
pnpm install
```

```bash
cp .env.example .env
```

```bash
pnpm db:migrate
```

```bash
pnpm db:seed
```

```bash
pnpm dev
```

In a second terminal, start the job worker:

```bash
pnpm worker
```

Open http://localhost:3000/login and sign in as `demo@example.com`. That opens the
fictional **Northwind Analytics (demo)** workspace with:

- subscribers with consent;
- a published popup and a signup page;
- a sent issue and a draft.

Everything there uses the mock SMS provider. No message can reach a real phone.

With no `ANTHROPIC_API_KEY`, the AI designer and writer use a deterministic mock
that is clearly labeled in the UI.

## Commands

| Command | What it does |
| --- | --- |
| `pnpm dev` | Build the SDK bundle, then run Next.js in development mode |
| `pnpm worker` | Run the background job worker (sends, CRM sync, webhooks, automations) |
| `pnpm db:migrate` / `pnpm db:reset` | Apply migrations in `supabase/migrations`, or drop the schemas and re-apply them (`db:reset` refuses to run in production) |
| `pnpm db:seed` | Create or replace the fictional demo workspace (refuses to run in production) |
| `pnpm secrets:rotate` | Re-encrypt stored integration secrets with the current key |
| `pnpm lint` / `pnpm typecheck` | ESLint / TypeScript |
| `pnpm test` | Vitest unit and integration tests. They need a Postgres database at `TEST_DATABASE_URL` (default `postgres://postgres:postgres@localhost:5432/signal_test`) |
| `pnpm e2e` | Playwright end-to-end tests against a local dev server in mock mode |
| `pnpm build` | Production build |

## Documentation

- [docs/architecture.md](docs/architecture.md): system design, data model, request flows and security model
- [docs/integrations.md](docs/integrations.md): Twilio, HubSpot, webhooks, Stripe, Anthropic, and the website SDK
- [docs/compliance.md](docs/compliance.md): how consent, opt-out, quiet hours and data rights are enforced, and what still needs counsel
- [docs/launch-checklist.md](docs/launch-checklist.md): what has to happen before real customers or real messages
- [docs/progress.md](docs/progress.md): what's built, what's verified, known gaps
- [CLAUDE.md](CLAUDE.md): conventions for contributors and coding agents
