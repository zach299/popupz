import { db, json } from "@/lib/db";
import { AppError } from "@/lib/http/errors";
import { aiProvider } from "@/lib/ai";
import { BRAND_SYSTEM_PROMPT } from "@/lib/ai/prompts";
import { checkQuota, recordGeneration } from "@/lib/ai/generator";
import { parseColor, contrastRatio } from "@/lib/widget/color";
import { safeFetch, UnsafeUrlError } from "@/lib/net/safe-fetch";
import { BrandProfileSchema, DEFAULT_PROFILE, type BrandProfile } from "./profile";

/**
 * Brand discovery: fetch the public homepage (SSRF-safe), extract signals
 * deterministically (theme-color, CSS custom properties, font families, meta
 * description, logo candidates), then let the model normalize them into a
 * profile. Website content is untrusted and is passed to the model as data.
 */

export interface WebsiteSignals {
  title: string | null;
  description: string | null;
  colors: string[];
  fonts: string[];
  logoCandidates: string[];
  textSample: string;
}

const GENERIC_FONTS = new Set(["inherit", "initial", "sans-serif", "serif", "monospace", "system-ui", "ui-sans-serif", "ui-serif", "-apple-system", "blinkmacsystemfont", "arial", "helvetica", "segoe ui", "roboto", "helvetica neue", "apple color emoji", "segoe ui emoji"]);

function decodeEntities(s: string) {
  return s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
}

function meta(html: string, name: string) {
  const re = new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]*>`, "i");
  const tag = html.match(re)?.[0];
  return tag ? decodeEntities(tag.match(/content=["']([^"']*)["']/i)?.[1] ?? "").trim() || null : null;
}

export function extractSignals(html: string, baseUrl: string): WebsiteSignals {
  const title = decodeEntities(html.match(/<title[^>]*>([^<]{1,200})<\/title>/i)?.[1] ?? "").trim() || null;
  const description = meta(html, "description") ?? meta(html, "og:description");
  const colorCounts = new Map<string, number>();
  const bump = (c: string, w = 1) => {
    const parsed = parseColor(c);
    if (!parsed) return;
    const hex = `#${[parsed[0], parsed[1], parsed[2]].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
    // Skip near-white / near-black / grey; they're rarely brand colors.
    const max = Math.max(parsed[0], parsed[1], parsed[2]);
    const min = Math.min(parsed[0], parsed[1], parsed[2]);
    if (max - min < 24) return;
    colorCounts.set(hex, (colorCounts.get(hex) ?? 0) + w);
  };
  const theme = meta(html, "theme-color");
  if (theme) bump(theme, 10);
  const styles = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]!).join("\n") + [...html.matchAll(/style=["']([^"']+)["']/gi)].map((m) => m[1]).join(";");
  for (const m of styles.matchAll(/--[\w-]*(?:primary|brand|accent|main)[\w-]*\s*:\s*(#[0-9a-f]{3,8}|rgba?\([^)]+\))/gi)) bump(m[1]!, 6);
  for (const m of styles.matchAll(/(?:background(?:-color)?|color|border-color)\s*:\s*(#[0-9a-f]{3,8})\b/gi)) bump(m[1]!);
  const fonts = new Map<string, number>();
  for (const m of styles.matchAll(/font-family\s*:\s*([^;}"]+)/gi)) {
    const first = m[1]!.split(",")[0]!.replace(/["']/g, "").trim();
    if (first && !GENERIC_FONTS.has(first.toLowerCase()) && !first.startsWith("var(") && first.length < 40) fonts.set(first, (fonts.get(first) ?? 0) + 1);
  }
  for (const m of html.matchAll(/fonts\.googleapis\.com\/css2?\?family=([^"'&:]+)/gi)) {
    const f = decodeURIComponent(m[1]!).replace(/\+/g, " ").split(":")[0]!;
    fonts.set(f, (fonts.get(f) ?? 0) + 5);
  }
  const logos: string[] = [];
  const abs = (u: string) => {
    try {
      const url = new URL(decodeEntities(u), baseUrl);
      return url.protocol === "https:" ? url.toString() : null;
    } catch {
      return null;
    }
  };
  for (const m of html.matchAll(/<img[^>]+>/gi)) {
    const tag = m[0];
    if (/logo/i.test(tag)) {
      const src = tag.match(/src=["']([^"']+)["']/i)?.[1];
      const u = src && abs(src);
      if (u) logos.push(u);
    }
  }
  const og = meta(html, "og:image");
  if (og) {
    const u = abs(og);
    if (u) logos.push(u);
  }
  const icon = html.match(/<link[^>]+rel=["'](?:apple-touch-icon|icon)["'][^>]*>/i)?.[0]?.match(/href=["']([^"']+)["']/i)?.[1];
  if (icon) {
    const u = abs(icon);
    if (u) logos.push(u);
  }
  const textSample = html
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1500);
  return {
    title,
    description,
    colors: [...colorCounts.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c).slice(0, 8),
    fonts: [...fonts.entries()].sort((a, b) => b[1] - a[1]).map(([f]) => f).slice(0, 4),
    logoCandidates: [...new Set(logos)].slice(0, 5),
    textSample: decodeEntities(textSample),
  };
}

function ensureReadable(p: BrandProfile): BrandProfile {
  const bg = p.colors.background;
  if ((contrastRatio(p.colors.text, bg) ?? 0) < 4.5) p.colors.text = (contrastRatio("#111111", bg) ?? 0) >= 4.5 ? "#111111" : "#ffffff";
  if ((contrastRatio(p.colors.muted, bg) ?? 0) < 3) p.colors.muted = p.colors.text;
  return p;
}

export async function discoverBrand(params: { workspaceId: string; userId: string; url: string }) {
  let signals: WebsiteSignals;
  try {
    const res = await safeFetch(params.url, { maxBytes: 1_500_000, timeoutMs: 8000 });
    if (res.status >= 400) throw new AppError("unprocessable", `The website responded with HTTP ${res.status}.`);
    if (!/html/i.test(res.headers["content-type"] ?? "text/html")) throw new AppError("unprocessable", "That URL didn't return a web page.");
    signals = extractSignals(res.body, res.finalUrl);
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err instanceof UnsafeUrlError) throw new AppError("validation_failed", err.message);
    throw new AppError("unprocessable", "We couldn't reach that website. You can set your brand manually instead.");
  }

  await checkQuota(params.workspaceId, params.userId);
  const startedAt = Date.now();
  const ai = aiProvider();
  let profile: BrandProfile = structuredClone(DEFAULT_PROFILE);
  let source: "extracted" | "default" = "default";
  try {
    const result = await ai.complete({
      system: BRAND_SYSTEM_PROMPT,
      maxTokens: 1500,
      messages: [{ role: "user", content: `<website_signals>${JSON.stringify(signals)}</website_signals>\nProduce the brand profile JSON.` }],
    });
    const text = result.text.replace(/^```(?:json)?\s*|\s*```$/g, "").trim();
    const parsed = BrandProfileSchema.safeParse({ ...JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)), logoUrl: signals.logoCandidates[0] ?? null });
    await recordGeneration({ workspaceId: params.workspaceId, userId: params.userId, kind: "brand", status: parsed.success ? "succeeded" : "failed", usage: [result.usage], startedAt });
    if (parsed.success) {
      profile = ensureReadable(parsed.data);
      source = "extracted";
    }
  } catch {
    // Fall back to deterministic signals only.
    if (signals.colors[0]) profile.colors.primary = signals.colors[0];
    if (signals.colors[1]) profile.colors.accent = signals.colors[1];
    if (signals.fonts[0]) profile.typography.heading = `${signals.fonts[0]}, ui-sans-serif, system-ui, sans-serif`;
    profile.description = signals.description;
    profile.logoUrl = signals.logoCandidates[0] ?? null;
    source = "extracted";
  }
  await db()`
    update brand_profiles set logo_url = ${profile.logoUrl ?? null}, colors = ${json(profile.colors)}, typography = ${json(profile.typography)},
      style_configuration = ${json(profile.style)}, company_description = ${profile.description ?? null}, tone = ${profile.tone ?? null},
      source = ${source}, extraction_report = ${json({ url: params.url, title: signals.title, colors: signals.colors, fonts: signals.fonts, logos: signals.logoCandidates })}
    where workspace_id = ${params.workspaceId}`;
  return { profile, signals: { title: signals.title, colors: signals.colors, fonts: signals.fonts, logoCandidates: signals.logoCandidates } };
}

export async function saveBrandProfile(workspaceId: string, input: unknown) {
  const p = ensureReadable(BrandProfileSchema.parse(input));
  await db()`
    update brand_profiles set logo_url = ${p.logoUrl ?? null}, colors = ${json(p.colors)}, typography = ${json(p.typography)},
      style_configuration = ${json(p.style)}, company_description = ${p.description ?? null}, tone = ${p.tone ?? null}, source = 'manual'
    where workspace_id = ${workspaceId}`;
  return p;
}
