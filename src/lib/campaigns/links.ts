import { db } from "@/lib/db";

/**
 * Tracked-link redirects. Clicks are recorded with a bot classification so
 * link scanners (carrier, security and preview bots) don't inflate metrics.
 * No cookies or fingerprinting: a click is attributed via the token only.
 */

const BOT_UA = /(bot|crawler|spider|slurp|preview|facebookexternalhit|whatsapp|telegrambot|slackbot|discordbot|twitterbot|linkedinbot|skypeuripreview|curl|wget|python-requests|go-http-client|headless|lighthouse|scanner|proofpoint|mimecast|barracuda|safelinks)/i;

export function classifyClick(userAgent: string | null, headers: { purpose?: string | null; secPurpose?: string | null }): "human" | "bot" | "scanner" | "unknown" {
  if (!userAgent) return "unknown";
  if (/(proofpoint|mimecast|barracuda|safelinks|scanner)/i.test(userAgent)) return "scanner";
  if (BOT_UA.test(userAgent)) return "bot";
  if (headers.purpose === "prefetch" || headers.secPurpose?.includes("prefetch")) return "bot";
  return "human";
}

export async function resolveTrackedLink(token: string, ctx: { userAgent: string | null; purpose?: string | null; secPurpose?: string | null; method: string }) {
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(token)) return null;
  const [link] = await db()<{ id: string; workspace_id: string; destination_url: string; subscriber_id: string | null; campaign_id: string | null }[]>`
    select id, workspace_id, destination_url, subscriber_id, campaign_id from tracked_links where redirect_token = ${token}`;
  if (!link) return null;
  const classification = ctx.method === "HEAD" ? "bot" : classifyClick(ctx.userAgent, ctx);
  await db()`insert into link_clicks (workspace_id, tracked_link_id, bot_classification) values (${link.workspace_id}, ${link.id}, ${classification})`;
  if (classification === "human" && link.subscriber_id) {
    await db()`update subscribers set last_clicked_at = now() where id = ${link.subscriber_id}`;
  }
  return link.destination_url;
}
