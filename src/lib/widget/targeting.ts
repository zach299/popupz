/**
 * Targeting engine. Pure functions with no DOM or framework dependencies so
 * the website SDK, the builder preview and the server share one
 * implementation. Only `import type` from the schema module is allowed here.
 */
import type { DisplayConfig, PageRule, Targeting } from "./schema";

export type Device = "desktop" | "tablet" | "mobile";

export interface PageContext {
  url: string;
  referrer: string;
  /** Viewport width in CSS px. */
  viewportWidth: number;
  /** Whether the primary pointer is coarse (touch). */
  touch: boolean;
}

export interface VisitorState {
  /** Epoch ms of the first recorded visit, if storage is permitted. */
  firstVisitAt: number | null;
  /** Page views in the current session. */
  sessionPageViews: number;
  /** True if a previous session was recorded. */
  returning: boolean;
}

export function detectDevice(viewportWidth: number, touch: boolean): Device {
  if (viewportWidth < 768) return "mobile";
  if (viewportWidth < 1024 && touch) return "tablet";
  return "desktop";
}

function safeUrl(input: string): URL | null {
  try {
    return new URL(input);
  } catch {
    return null;
  }
}

function normalizePath(path: string) {
  const p = path.trim().toLowerCase();
  const withSlash = p.startsWith("/") ? p : `/${p}`;
  return withSlash.length > 1 ? withSlash.replace(/\/+$/, "") : withSlash;
}

export function matchRule(rule: PageRule, url: URL): boolean {
  const full = `${url.host}${url.pathname}${url.search}`.toLowerCase();
  const href = url.href.toLowerCase();
  const value = rule.value.trim().toLowerCase();
  const path = normalizePath(url.pathname);
  switch (rule.op) {
    case "equals": {
      const v = value.replace(/^https?:\/\//, "").replace(/\/+$/, "");
      return full.replace(/\/+$/, "") === v || href.replace(/\/+$/, "") === value.replace(/\/+$/, "");
    }
    case "contains":
      return href.includes(value);
    case "not_contains":
      return !href.includes(value);
    case "starts_with":
      return href.startsWith(value) || full.startsWith(value.replace(/^https?:\/\//, "")) || path.startsWith(normalizePath(value));
    case "path_equals":
      return path === normalizePath(value);
    case "path_starts_with":
      return path === normalizePath(value) || path.startsWith(`${normalizePath(value)}/`);
    case "not_path_starts_with":
      return !(path === normalizePath(value) || path.startsWith(`${normalizePath(value)}/`));
  }
}

const EXCLUDE_OPS = new Set<PageRule["op"]>(["not_contains", "not_path_starts_with"]);

/**
 * Page rules: every exclusion rule must hold; if there are any inclusion rules,
 * at least one must match.
 */
export function matchPages(pages: Targeting["pages"], url: URL): boolean {
  if (pages.mode === "all" || pages.rules.length === 0) return true;
  const excludes = pages.rules.filter((r) => EXCLUDE_OPS.has(r.op));
  const includes = pages.rules.filter((r) => !EXCLUDE_OPS.has(r.op));
  if (!excludes.every((r) => matchRule(r, url))) return false;
  return includes.length === 0 || includes.some((r) => matchRule(r, url));
}

const SEARCH_ENGINES = /(^|\.)(google|bing|duckduckgo|yahoo|baidu|yandex|ecosia|startpage|brave)\./i;
const SOCIAL = /(^|\.)(linkedin|lnkd|twitter|x|t|facebook|fb|instagram|reddit|youtube|threads|bsky|mastodon)\.(com|co|in|app|social)$/i;
const DEFAULT_PAID_PARAMS = ["gclid", "gbraid", "wbraid", "msclkid", "li_fat_id", "fbclid", "ttclid"];
const PAID_MEDIUMS = new Set(["cpc", "ppc", "paid", "paid_social", "paidsocial", "display", "cpm"]);

export type TrafficSource = "direct" | "paid" | "organic_search" | "social" | "referral";

/**
 * Best-effort traffic classification from the landing URL and document.referrer.
 * Referrers are often stripped (Referrer-Policy, apps, HTTPS→HTTP); in that
 * case traffic is reported as "direct", which really means "unknown origin".
 */
export function classifyTraffic(url: URL, referrer: string, paidParameters: string[] = []): TrafficSource {
  const params = url.searchParams;
  const medium = (params.get("utm_medium") ?? "").toLowerCase();
  const paidKeys = [...DEFAULT_PAID_PARAMS, ...paidParameters.map((p) => p.toLowerCase())];
  if (PAID_MEDIUMS.has(medium) || paidKeys.some((k) => params.has(k))) return "paid";
  const ref = safeUrl(referrer);
  if (!ref || ref.host === url.host) {
    if (medium === "social") return "social";
    return "direct";
  }
  if (SEARCH_ENGINES.test(ref.hostname)) return "organic_search";
  if (SOCIAL.test(ref.hostname) || medium === "social") return "social";
  return "referral";
}

function domainMatches(host: string, domain: string) {
  const d = domain.trim().toLowerCase().replace(/^\*\./, "");
  const h = host.toLowerCase();
  return h === d || h.endsWith(`.${d}`);
}

function inList(list: string[], value: string | null) {
  if (list.length === 0) return true;
  if (!value) return false;
  const v = value.toLowerCase();
  return list.some((x) => x.trim().toLowerCase() === v);
}

export function matchTraffic(traffic: Targeting["traffic"], url: URL, referrer: string): boolean {
  const p = url.searchParams;
  if (!inList(traffic.utmSource, p.get("utm_source"))) return false;
  if (!inList(traffic.utmMedium, p.get("utm_medium"))) return false;
  if (!inList(traffic.utmCampaign, p.get("utm_campaign"))) return false;
  if (traffic.referrerDomains.length) {
    const ref = safeUrl(referrer);
    if (!ref || !traffic.referrerDomains.some((d) => domainMatches(ref.hostname, d))) return false;
  }
  if (traffic.sources.length) {
    const source = classifyTraffic(url, referrer, traffic.paidParameters);
    if (!traffic.sources.includes(source)) return false;
  }
  return true;
}

export function matchVisitor(visitors: Targeting["visitors"], state: VisitorState, now: number): boolean {
  if (visitors.type === "new" && state.returning) return false;
  if (visitors.type === "returning" && !state.returning) return false;
  if (state.sessionPageViews < visitors.minPageViewsThisSession) return false;
  if (visitors.minDaysSinceFirstVisit > 0) {
    if (!state.firstVisitAt) return false;
    if (now - state.firstVisitAt < visitors.minDaysSinceFirstVisit * 86_400_000) return false;
  }
  return true;
}

export interface TargetingResult {
  eligible: boolean;
  reason?: "page" | "device" | "traffic" | "visitor" | "invalid_url";
}

export function evaluateTargeting(display: DisplayConfig, ctx: PageContext, visitor: VisitorState, now = Date.now()): TargetingResult {
  const url = safeUrl(ctx.url);
  if (!url) return { eligible: false, reason: "invalid_url" };
  const t = display.targeting;
  if (!matchPages(t.pages, url)) return { eligible: false, reason: "page" };
  if (!t.devices.includes(detectDevice(ctx.viewportWidth, ctx.touch))) return { eligible: false, reason: "device" };
  if (!matchTraffic(t.traffic, url, ctx.referrer)) return { eligible: false, reason: "traffic" };
  if (!matchVisitor(t.visitors, visitor, now)) return { eligible: false, reason: "visitor" };
  return { eligible: true };
}

/** Widgets that take over the viewport; at most one may show at a time. */
export const BLOCKING_TYPES = new Set(["modal", "fullscreen"]);

export interface CandidateWidget {
  id: string;
  type: string;
  priority: number;
  publishedAt: string;
}

/**
 * Deterministic conflict resolution: lower priority number wins, then most
 * recently published, then id. Only one blocking widget (modal/fullscreen)
 * and one widget per edge position are kept.
 */
export function resolveConflicts<T extends CandidateWidget & { position: string }>(candidates: T[]): T[] {
  const sorted = [...candidates].sort(
    (a, b) => a.priority - b.priority || b.publishedAt.localeCompare(a.publishedAt) || a.id.localeCompare(b.id),
  );
  const taken = new Set<string>();
  const out: T[] = [];
  for (const c of sorted) {
    const slot = BLOCKING_TYPES.has(c.type) ? "blocking" : c.type === "inline" ? `inline:${c.id}` : `pos:${c.position}`;
    if (taken.has(slot)) continue;
    taken.add(slot);
    out.push(c);
  }
  return out;
}
