import { resolveTxt } from "node:dns/promises";
import { db } from "@/lib/db";
import { brand } from "@/lib/config/brand";
import { env } from "@/lib/env";
import { AppError, notFound } from "@/lib/http/errors";
import { audit } from "@/lib/audit";
import { randomToken } from "@/lib/crypto";
import { publicSiteId } from "@/lib/ids";
import { safeFetch } from "@/lib/net/safe-fetch";
import { domainFromUrl, normalizeWebsite } from "@/lib/workspace/service";

/**
 * Site ownership verification, required before popups go live:
 *  - snippet: the SDK has loaded from the domain (recorded on manifest fetch),
 *    or the homepage HTML contains the install snippet;
 *  - dns: TXT record `<brand>-site-verification=<token>` on the domain.
 */

export interface SiteRow {
  id: string;
  workspace_id: string;
  name: string;
  domain: string;
  public_site_id: string;
  verification_status: "pending" | "verified" | "failed";
  verification_method: string | null;
  verification_token: string;
  verified_at: Date | null;
  last_seen_at: Date | null;
  last_seen_url: string | null;
  allow_subdomains: boolean;
}

export function sdkUrl() {
  return new URL("/sdk/v1/signal.js", env().WIDGET_CDN_URL ?? env().APP_URL).toString();
}

export function installSnippet(site: Pick<SiteRow, "public_site_id">) {
  return `<script async src="${sdkUrl()}" data-site="${site.public_site_id}"></script>`;
}

export function dnsRecord(site: Pick<SiteRow, "verification_token" | "domain">) {
  return { type: "TXT", host: site.domain, value: `${brand.name.toLowerCase()}-site-verification=${site.verification_token}` };
}

export async function listSites(workspaceId: string) {
  return db()<SiteRow[]>`select * from sites where workspace_id = ${workspaceId} order by created_at`;
}

export async function addSite(params: { workspaceId: string; userId: string; url: string }) {
  const website = normalizeWebsite(params.url);
  const domain = website ? domainFromUrl(website) : null;
  if (!domain) throw new AppError("validation_failed", "Enter a valid website address.");
  const [s] = await db()<SiteRow[]>`
    insert into sites (workspace_id, name, domain, public_site_id, verification_token)
    values (${params.workspaceId}, ${domain}, ${domain}, ${publicSiteId()}, ${randomToken(16)})
    on conflict (workspace_id, domain) do update set name = excluded.name
    returning *`;
  await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: "site.added", resourceType: "site", resourceId: s!.id, metadata: { domain } });
  return s!;
}

export async function verifySite(params: { workspaceId: string; userId: string; siteId: string; method: "snippet" | "dns" }) {
  const [site] = await db()<SiteRow[]>`select * from sites where id = ${params.siteId} and workspace_id = ${params.workspaceId}`;
  if (!site) throw notFound("Site");
  if (site.verification_status === "verified") return { verified: true, message: "Already verified." };
  let verified = false;
  let message = "";
  if (params.method === "dns") {
    try {
      const records = (await resolveTxt(site.domain)).map((r) => r.join(""));
      verified = records.includes(dnsRecord(site).value);
      message = verified ? "DNS record found." : "We couldn't find the TXT record yet. DNS changes can take a while to propagate.";
    } catch {
      message = "We couldn't look up DNS records for this domain yet.";
    }
  } else {
    if (site.last_seen_at && site.last_seen_url) {
      verified = true;
      message = `The snippet loaded on ${site.last_seen_url}.`;
    } else {
      try {
        const res = await safeFetch(`https://${site.domain}/`, { maxBytes: 2_000_000 });
        verified = res.body.includes(site.public_site_id);
        message = verified ? "Snippet found on your homepage." : "We didn't find the snippet on your homepage. Install it and load any page on your site, then try again.";
      } catch {
        message = "We couldn't reach your website. Check that it's publicly accessible, or verify with DNS instead.";
      }
    }
  }
  if (verified) {
    await db()`update sites set verification_status = 'verified', verification_method = ${params.method}, verified_at = now() where id = ${site.id}`;
    await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: "site.verified", resourceType: "site", resourceId: site.id, metadata: { method: params.method } });
  }
  return { verified, message };
}

/** Called by the public manifest endpoint: remember that the SDK loaded on a matching page. */
export async function recordSdkSeen(siteId: string, pageUrl: string | null) {
  if (!pageUrl) return;
  await db()`
    update sites set last_seen_at = now(), last_seen_url = ${pageUrl.slice(0, 500)}
    where id = ${siteId} and (last_seen_at is null or last_seen_at < now() - interval '10 minutes')`;
}
