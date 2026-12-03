/**
 * Seeds a clearly labeled, fictional demo workspace for local development.
 *
 *   pnpm db:seed
 *
 * - Everything is fictional: "Northwind Analytics (demo)" at northwind.example,
 *   subscribers at example.com with phone numbers in the 555-01xx fictional range.
 * - The workspace is flagged is_demo and uses the mock SMS provider, so nothing
 *   it does can reach a real phone or carrier.
 * - Re-running replaces the previous demo workspace.
 * - Refuses to run when NODE_ENV=production.
 *
 * Sign in locally (ALLOW_DEV_AUTH=true) as demo@example.com to explore it.
 */
import "dotenv/config";
import type { BrandInput } from "@/lib/widget/templates";

if (process.env.NODE_ENV === "production") {
  console.error("Refusing to seed demo data in production.");
  process.exit(1);
}

const DEMO_EMAIL = "demo@example.com";
const DEMO_SLUG = "northwind-demo";
const DOMAIN = "northwind.example";

/** An IANA zone where it is currently early afternoon, so seeded sends are inside quiet hours. */
function daytimeZone() {
  let offset = 13 - new Date().getUTCHours();
  if (offset > 14) offset -= 24;
  if (offset < -12) offset += 24;
  return offset === 0 ? "Etc/GMT" : `Etc/GMT${offset > 0 ? "-" : "+"}${Math.abs(offset)}`;
}

const FIRST = ["Avery", "Jordan", "Riley", "Casey", "Morgan", "Quinn", "Taylor", "Rowan", "Parker", "Drew", "Emerson", "Hayden", "Reese", "Skyler", "Logan", "Sasha", "Jamie", "Kendall", "Blake", "Cameron"];
const LAST = ["Lee", "Patel", "Garcia", "Nguyen", "Kim", "Okafor", "Silva", "Novak", "Cohen", "Haddad"];
const COMPANIES = ["Contoso", "Fabrikam", "Tailspin Toys", "Wide World Importers", "Adventure Works", "Litware", "Proseware", "Fourth Coffee"];
const TITLES = ["VP Sales", "RevOps Lead", "Head of Marketing", "Sales Director", "CRO", "Demand Gen Manager"];
const SOURCES = ["linkedin", "newsletter", "google", "webinar"];

async function main() {
  const { db, closeDb } = await import("@/lib/db");
  const { createWorkspace } = await import("@/lib/workspace/service");
  const { createWidget, publishWidget } = await import("@/lib/widget/service");
  const { buildTemplate, DEFAULT_BRAND } = await import("@/lib/widget/templates");
  const { createSignupPageRow } = await import("@/lib/signup-pages/service");
  const { captureSubmission } = await import("@/lib/audience/capture");
  const { processInbound } = await import("@/lib/sms/inbound");
  const { saveCampaign, scheduleCampaign, audienceBreakdown } = await import("@/lib/campaigns/service");
  const { connectMockCrm } = await import("@/lib/crm/service");
  const { drainJobs } = await import("@/lib/jobs/queue");
  const { jobHandlers } = await import("@/lib/jobs/handlers");

  const sql = db();
  const runJobs = async () => {
    for (let i = 0; i < 6; i++) {
      await sql`update jobs set run_at = now() where status = 'queued' and run_at <= now() + interval '1 hour' and type <> 'automations.run_step'`;
      const n = await drainJobs(jobHandlers, { maxJobs: 2000 });
      if (!n) break;
    }
  };

  try {
    // Replace any previous demo workspace (only ones flagged as demo).
    const old = await sql<{ id: string }[]>`select id from workspaces where is_demo and (slug = ${DEMO_SLUG} or slug like ${DEMO_SLUG + "-%"})`;
    for (const w of old) {
      // Cascades to everything the workspace owns, including its (demo) consent records.
      await sql`delete from workspaces where id = ${w.id}`;
    }
    if (old.length) console.log(`removed ${old.length} previous demo workspace(s)`);

    const [existing] = await sql<{ id: string }[]>`select id from users where lower(email) = ${DEMO_EMAIL}`;
    const userId = existing?.id ?? (await sql<{ id: string }[]>`insert into users (email, name) values (${DEMO_EMAIL}, 'Demo User') returning id`)[0]!.id;

    const ws = await createWorkspace(userId, { name: "Northwind Analytics (demo)", websiteUrl: `https://${DOMAIN}`, isDemo: true, timezone: "America/New_York" });
    await sql`update workspaces set slug = ${DEMO_SLUG}, billing_status = 'active', plan = 'starter', onboarding_completed_at = now() where id = ${ws.id}`;
    await sql`update billing_accounts set plan = 'starter', subscription_status = 'trialing', trial_ends_at = now() + interval '14 days' where workspace_id = ${ws.id}`;
    await sql`update sites set verification_status = 'verified', verified_at = now() where workspace_id = ${ws.id}`;
    await sql`
      update brand_profiles set company_description = 'Fictional B2B analytics company used for demos.',
        tone = 'Plain-spoken, data-first', colors = colors || '{"primary":"#0f3d3e","accent":"#e07a2f"}'::jsonb
      where workspace_id = ${ws.id}`;
    const [nl] = await sql<{ id: string }[]>`
      update newsletters set name = 'The Pipeline Briefing', description = 'One number, one chart, one link. Twice a month.',
        frequency_label = 'Up to 2 msgs/month', double_opt_in = true,
        confirmation_message = 'Northwind: Reply Y to confirm The Pipeline Briefing by text (up to 2 msgs/mo). Msg & data rates may apply. Reply STOP to cancel.',
        welcome_message = 'You''re in. The next Pipeline Briefing lands in a week or two. Reply HELP for help, STOP to opt out.'
      where workspace_id = ${ws.id} and is_default returning id`;
    const [sender] = await sql<{ id: string; phone_number: string }[]>`
      insert into sms_senders (workspace_id, provider, mode, phone_number, registration_status, sending_status, business_name)
      values (${ws.id}, 'mock', 'mock', '+15555550100', 'approved', 'enabled', 'Northwind Analytics (demo)')
      returning id, phone_number`;
    await connectMockCrm({ workspaceId: ws.id, userId });

    const brand: BrandInput = { ...DEFAULT_BRAND, companyName: "Northwind", primaryColor: "#0f3d3e", accentColor: "#e07a2f", textColor: "#111827", mutedColor: "#6b7280" };
    const popupSpec = buildTemplate("two_step", brand);
    const popup = await createWidget({ workspaceId: ws.id, userId, name: "Blog exit-intent briefing", spec: popupSpec, newsletterId: nl!.id, source: "seed" });
    const popupPub = await publishWidget({ workspaceId: ws.id, widgetId: popup.id, userId });

    const pageSpec = buildTemplate("signup_page", brand);
    const page = await createWidget({ workspaceId: ws.id, userId, name: "Conference booth", kind: "signup_page", spec: pageSpec, newsletterId: nl!.id, source: "seed" });
    await createSignupPageRow(ws.id, page.id, "booth");
    await publishWidget({ workspaceId: ws.id, widgetId: page.id, userId });

    // An unpublished draft, to show the draft state in the builder.
    await createWidget({ workspaceId: ws.id, userId, name: "Pricing page corner prompt (draft)", spec: buildTemplate("floating", brand), newsletterId: nl!.id, source: "seed" });

    // Subscribers: captured through the real pipeline so consent evidence is genuine for the demo.
    const zone = daytimeZone();
    const ctx = { ip: "203.0.113.10", origin: `https://${DOMAIN}`, userAgent: "seed-script", channel: "widget" as const };
    const people: { id: string; phone: string }[] = [];
    const TOTAL = 48;
    for (let i = 0; i < TOTAL; i++) {
      const first = FIRST[i % FIRST.length]!;
      const last = LAST[(i * 7) % LAST.length]!;
      const phone = `+1${["415", "212", "312", "617"][i % 4]}5550${String(100 + (i % 100)).slice(-3)}`;
      const email = `${first}.${last}.${i}@example.com`.toLowerCase();
      const utm = SOURCES[i % SOURCES.length]!;
      const key = `seed_${ws.id.slice(0, 8)}_${i}`;
      await captureSubmission(
        { widgetId: popup.id, versionId: popupPub.versionId, submissionKey: key, stepId: "email", fields: { email }, smsConsent: false, emailConsent: false, hp: "", elapsedMs: 6000, pageUrl: `https://${DOMAIN}/blog/q3-benchmarks?utm_source=${utm}&utm_campaign=q3` },
        ctx,
      );
      // About one in six visitors stops after the email step.
      if (i % 6 === 5) continue;
      const r = await captureSubmission({ widgetId: popup.id, versionId: popupPub.versionId, submissionKey: key, stepId: "sms", fields: { phone }, smsConsent: true, emailConsent: false, hp: "", elapsedMs: 11000 }, ctx);
      if (!r.subscriberId) continue;
      const daysAgo = Math.floor(((TOTAL - i) / TOTAL) * 28);
      await sql`
        update subscribers set timezone = ${zone}, first_name = ${first}, last_name = ${last},
          company = ${COMPANIES[i % COMPANIES.length]!}, job_title = ${TITLES[i % TITLES.length]!},
          created_at = now() - make_interval(days => ${daysAgo}, hours => ${i % 9})
        where id = ${r.subscriberId}`;
      people.push({ id: r.subscriberId, phone });
    }
    await runJobs(); // confirmation texts (mock)

    const inbound = (from: string, body: string) =>
      processInbound("mock", { providerMessageId: `SMseed${Math.random().toString(36).slice(2)}`, from, to: sender!.phone_number, body, messagingServiceSid: null, optOutType: null } as never);
    for (const [i, p] of people.entries()) {
      if (i % 8 === 7) continue; // never confirmed
      await inbound(p.phone, i % 3 === 0 ? "Y" : "yes");
      if (i % 13 === 12) await inbound(p.phone, "STOP");
    }
    await runJobs(); // welcome texts + CRM sync (mock)

    // Tags and a saved segment.
    const [tag] = await sql<{ id: string }[]>`insert into tags (workspace_id, name) values (${ws.id}, 'event: booth') returning id`;
    for (const p of people.filter((_, i) => i % 4 === 1)) {
      await sql`insert into subscriber_tags (subscriber_id, tag_id, workspace_id) values (${p.id}, ${tag!.id}, ${ws.id})`;
    }
    await sql`
      insert into segments (workspace_id, name, description, filter_specification)
      values (${ws.id}, 'From LinkedIn', 'Subscribers whose first visit came from LinkedIn.', ${sql.json({ utmSource: "linkedin" })})`;

    // Issue #1: sent through the mock provider.
    const issue1 = await saveCampaign({
      workspaceId: ws.id,
      userId,
      input: {
        name: "Issue #1 — Q3 pipeline velocity",
        type: "newsletter_issue",
        senderId: sender!.id,
        messageBody: "Northwind: Hi {{first_name|there}} — median B2B pipeline velocity fell 9% in Q3. The 3 teams that grew it all did one thing: https://northwind.example/q3",
        audience: { newsletterId: nl!.id },
        linkTracking: true,
      },
    });
    const b = await audienceBreakdown(ws.id, { newsletterId: nl!.id });
    await scheduleCampaign({ workspaceId: ws.id, userId, campaignId: issue1.id, sendAt: null, confirmedRecipients: b.eligible });
    await runJobs();
    // Simulated delivery receipts and a few human clicks, so the report has numbers.
    await sql`update messages set status = 'delivered', delivered_at = now() where campaign_id = ${issue1.id} and status in ('sent', 'queued', 'sending')`;
    const links = await sql<{ id: string }[]>`select id from tracked_links where campaign_id = ${issue1.id} order by created_at limit 9`;
    for (const [i, l] of links.entries()) {
      await sql`insert into link_clicks (workspace_id, tracked_link_id, bot_classification) values (${ws.id}, ${l.id}, ${i < 7 ? "human" : "bot"})`;
    }
    await sql`update campaigns set completed_at = coalesce(completed_at, now() - interval '3 days'), started_at = coalesce(started_at, now() - interval '3 days') where id = ${issue1.id}`;

    // Issue #2: a draft.
    await saveCampaign({
      workspaceId: ws.id,
      userId,
      input: {
        name: "Issue #2 — Forecast accuracy (draft)",
        type: "newsletter_issue",
        senderId: sender!.id,
        messageBody: "Northwind: Forecasts missed by 18% on average last quarter. Here's the one input that predicted the miss: https://northwind.example/forecast",
        audience: { newsletterId: nl!.id },
        linkTracking: true,
      },
    });

    const [counts] = await sql<{ subs: number; msgs: number }[]>`
      select (select count(*)::int from subscribers where workspace_id = ${ws.id}) as subs,
             (select count(*)::int from messages where workspace_id = ${ws.id}) as msgs`;
    console.log(`demo workspace ready: /app/${DEMO_SLUG}`);
    console.log(`  ${counts!.subs} fictional subscribers, ${counts!.msgs} mock messages, ${b.eligible} eligible for issues`);
    console.log(`  sign in as ${DEMO_EMAIL} (requires ALLOW_DEV_AUTH=true)`);
  } finally {
    await closeDb();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
