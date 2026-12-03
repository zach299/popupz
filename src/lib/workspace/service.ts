import { db, json, type Tx } from "@/lib/db";
import { publicSiteId, slugify, shortId } from "@/lib/ids";
import { randomToken } from "@/lib/crypto";
import { DEFAULT_PROFILE } from "@/lib/brand/profile";
import { buildConsentConfig } from "@/lib/widget/policy";
import { audit } from "@/lib/audit";

export function domainFromUrl(input: string | null | undefined): string | null {
  if (!input) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
    return u.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

export function normalizeWebsite(input: string | null | undefined): string | null {
  const domain = domainFromUrl(input);
  return domain ? `https://${domain}` : null;
}

async function uniqueSlug(tx: Tx, base: string) {
  const root = slugify(base, 40).replace(/^-/, "") || "workspace";
  const candidate = root.length >= 2 ? root : `${root}-ws`;
  for (let i = 0; i < 20; i++) {
    const slug = i === 0 ? candidate : `${candidate}-${shortId(4)}`;
    const [exists] = await tx`select 1 from workspaces where slug = ${slug}`;
    if (!exists) return slug;
  }
  return `${candidate}-${shortId(8)}`;
}

export interface CreateWorkspaceInput {
  name: string;
  websiteUrl?: string | null;
  timezone?: string;
  isDemo?: boolean;
}

/** Creates a workspace with an owner, default newsletter, site, brand profile and billing account. */
export async function createWorkspace(userId: string, input: CreateWorkspaceInput) {
  const website = normalizeWebsite(input.websiteUrl);
  const domain = domainFromUrl(website);
  const result = await db().begin(async (tx) => {
    const slug = await uniqueSlug(tx, input.name);
    const [ws] = await tx<{ id: string; slug: string }[]>`
      insert into workspaces (name, slug, website_url, timezone, is_demo, settings)
      values (${input.name.trim().slice(0, 120)}, ${slug}, ${website}, ${input.timezone ?? "America/New_York"},
              ${input.isDemo ?? false}, ${json({
                privacyUrl: website ? `${website}/privacy` : null,
                termsUrl: website ? `${website}/terms` : null,
                quietHours: { start: "21:00", end: "08:00", mode: "recipient_or_workspace" },
                storageMode: "full",
              })})
      returning id, slug`;
    await tx`insert into workspace_members (workspace_id, user_id, role, can_send_campaigns) values (${ws!.id}, ${userId}, 'owner', true)`;
    await tx`
      insert into brand_profiles (workspace_id, logo_url, colors, typography, style_configuration, company_description, tone, source)
      values (${ws!.id}, null, ${json(DEFAULT_PROFILE.colors)}, ${json(DEFAULT_PROFILE.typography)}, ${json(DEFAULT_PROFILE.style)},
              null, ${DEFAULT_PROFILE.tone ?? null}, 'default')`;
    await tx`
      insert into newsletters (workspace_id, name, slug, description, frequency_label, is_default, double_opt_in,
                               confirmation_message, welcome_message)
      values (${ws!.id}, ${`${input.name.trim()} Briefing`.slice(0, 80)}, 'briefing',
              'Short, useful updates by text.', 'Up to 4 msgs/month', true, true,
              ${`${input.name.trim()}: Reply Y to confirm your subscription to text updates. Msg & data rates may apply. Reply STOP to cancel.`},
              ${`You're in! Thanks for subscribing to ${input.name.trim()} by text. Reply HELP for help, STOP to opt out.`})`;
    if (domain) {
      await tx`
        insert into sites (workspace_id, name, domain, public_site_id, verification_token)
        values (${ws!.id}, ${domain}, ${domain}, ${publicSiteId()}, ${randomToken(16)})`;
    }
    await tx`insert into billing_accounts (workspace_id, plan) values (${ws!.id}, 'free')`;
    return ws!;
  });
  await audit({ workspaceId: result.id, actorId: userId, action: "workspace.created", resourceType: "workspace", resourceId: result.id });
  return result;
}

export interface NewsletterRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  frequency_label: string;
  welcome_message: string | null;
  double_opt_in: boolean;
  confirmation_message: string | null;
  status: string;
  is_default: boolean;
}

export async function getNewsletter(workspaceId: string, newsletterId?: string | null): Promise<NewsletterRow | null> {
  const [row] = newsletterId
    ? await db()<NewsletterRow[]>`select * from newsletters where workspace_id = ${workspaceId} and id = ${newsletterId}`
    : await db()<NewsletterRow[]>`select * from newsletters where workspace_id = ${workspaceId} order by is_default desc, created_at limit 1`;
  return row ?? null;
}

/** The consent configuration (disclosure text etc.) that policy injects into a widget. */
export async function consentConfigFor(workspaceId: string, newsletterId?: string | null) {
  const [ws] = await db()<{ name: string; settings: Record<string, string | null> }[]>`select name, settings from workspaces where id = ${workspaceId}`;
  const newsletter = await getNewsletter(workspaceId, newsletterId);
  return buildConsentConfig({
    companyName: ws?.name ?? "Our company",
    newsletterName: newsletter?.name ?? "text updates",
    frequencyLabel: newsletter?.frequency_label ?? "Message frequency varies",
    privacyUrl: ws?.settings?.privacyUrl ?? null,
    termsUrl: ws?.settings?.termsUrl ?? null,
    disclosureTemplate: (ws?.settings?.disclosureTemplate as string | undefined) ?? null,
  });
}
