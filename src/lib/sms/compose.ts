/**
 * Message composition: merge fields, footer, link tracking placeholders.
 *
 * Merge field syntax: {{field}} or {{field|fallback}}. Allowed fields:
 * first_name, last_name, company, job_title, newsletter_name, company_name,
 * custom_<key>, link. Malformed or unknown fields are rejected at
 * composition time so they never reach recipients.
 */
export const MERGE_FIELDS = ["first_name", "last_name", "company", "job_title", "newsletter_name", "company_name", "event_name", "link"] as const;

const TOKEN = /\{\{\s*([^{}|]*?)\s*(?:\|\s*([^{}]*?)\s*)?\}\}/g;

export interface MergeIssue {
  token: string;
  message: string;
}

export function validateTemplate(body: string): MergeIssue[] {
  const issues: MergeIssue[] = [];
  const stripped = body.replace(TOKEN, "");
  if (/\{\{|\}\}/.test(stripped)) issues.push({ token: "{{", message: "Unclosed or malformed merge field." });
  for (const m of body.matchAll(TOKEN)) {
    const name = m[1] ?? "";
    if (!(MERGE_FIELDS as readonly string[]).includes(name) && !/^custom_[a-z0-9_]{1,40}$/.test(name)) {
      issues.push({ token: m[0], message: `Unknown merge field "${name}".` });
    }
    if ((m[2] ?? "").length > 60) issues.push({ token: m[0], message: "Fallback is too long." });
  }
  return issues;
}

export interface MergeContext {
  first_name?: string | null;
  last_name?: string | null;
  company?: string | null;
  job_title?: string | null;
  newsletter_name?: string | null;
  company_name?: string | null;
  event_name?: string | null;
  link?: string | null;
  custom?: Record<string, unknown>;
}

function clean(v: unknown, max = 60): string {
  if (typeof v !== "string") return "";
  // Strip control characters and collapse whitespace; cap length.
  return v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

export function renderTemplate(body: string, ctx: MergeContext): string {
  return body.replace(TOKEN, (_all, rawName: string, fallback?: string) => {
    const name = rawName.trim();
    const value = name.startsWith("custom_") ? ctx.custom?.[name.slice(7)] : ctx[name as keyof MergeContext];
    // Links must stay intact (and contain no whitespace); text fields are capped.
    const v = name === "link" ? clean(value, 2000).replace(/\s/g, "") : clean(value);
    return v || clean(fallback ?? "");
  });
}

export interface FooterOptions {
  senderName: string;
  /** Include opt-out instructions (always for the first message and periodically). */
  includeOptOut: boolean;
}

/** Ensures messages identify the sender and include opt-out language. */
export function withComplianceFooter(body: string, opts: FooterOptions): string {
  let out = body.trim();
  const name = opts.senderName.trim();
  if (name && !out.toLowerCase().startsWith(name.toLowerCase())) out = `${name}: ${out}`;
  if (opts.includeOptOut && !/\b(reply|text)\s+stop\b/i.test(out)) out = `${out}\nReply STOP to opt out.`;
  return out;
}

const URL_RE = /\bhttps?:\/\/[^\s<>"']+/gi;

export function extractUrls(body: string): string[] {
  return Array.from(new Set(body.match(URL_RE) ?? [])).map((u) => u.replace(/[.,!?)]+$/, ""));
}

/** Link shorteners and patterns commonly associated with spam/phishing. */
const SUSPICIOUS = [/bit\.ly/i, /tinyurl\.com/i, /goo\.gl/i, /t\.co\//i, /ow\.ly/i, /is\.gd/i, /cutt\.ly/i, /rebrand\.ly/i, /\b\d{1,3}(\.\d{1,3}){3}\b/, /@/];

export function suspiciousLinks(body: string): string[] {
  return extractUrls(body).filter((u) => SUSPICIOUS.some((re) => re.test(u)));
}

export function addUtm(url: string, utm: { source?: string; medium?: string; campaign?: string }): string {
  try {
    const u = new URL(url);
    if (utm.source && !u.searchParams.has("utm_source")) u.searchParams.set("utm_source", utm.source);
    if (utm.medium && !u.searchParams.has("utm_medium")) u.searchParams.set("utm_medium", utm.medium);
    if (utm.campaign && !u.searchParams.has("utm_campaign")) u.searchParams.set("utm_campaign", utm.campaign);
    return u.toString();
  } catch {
    return url;
  }
}
