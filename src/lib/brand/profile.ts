import { z } from "zod";
import { DEFAULT_BRAND, type BrandInput } from "@/lib/widget/templates";
import { Color } from "@/lib/widget/schema";

export const BrandProfileSchema = z.object({
  logoUrl: z.string().url().startsWith("https://").nullable().optional(),
  colors: z.object({
    primary: Color,
    accent: Color,
    background: Color,
    text: Color,
    muted: Color,
    secondary: z.array(Color).max(6).default([]),
  }),
  typography: z.object({
    heading: z.string().max(120),
    body: z.string().max(120),
  }),
  style: z.object({
    radius: z.number().min(0).max(32),
    buttonStyle: z.enum(["solid", "outline", "pill"]).default("solid"),
    aesthetic: z.string().max(200).default("Clean and modern"),
  }),
  description: z.string().max(1000).nullable().optional(),
  tone: z.string().max(300).nullable().optional(),
});
export type BrandProfile = z.infer<typeof BrandProfileSchema>;

export const DEFAULT_PROFILE: BrandProfile = {
  logoUrl: null,
  colors: {
    primary: DEFAULT_BRAND.primaryColor,
    accent: DEFAULT_BRAND.accentColor,
    background: DEFAULT_BRAND.backgroundColor,
    text: DEFAULT_BRAND.textColor,
    muted: DEFAULT_BRAND.mutedColor,
    secondary: [],
  },
  typography: { heading: DEFAULT_BRAND.headingFont, body: DEFAULT_BRAND.bodyFont },
  style: { radius: DEFAULT_BRAND.radius, buttonStyle: "solid", aesthetic: "Clean, minimal and editorial" },
  description: null,
  tone: "Clear, confident and helpful",
};

export interface BrandProfileRow {
  logo_url: string | null;
  colors: Record<string, unknown>;
  typography: Record<string, unknown>;
  style_configuration: Record<string, unknown>;
  company_description: string | null;
  tone: string | null;
  source: string;
}

export function profileFromRow(row: BrandProfileRow | undefined | null): BrandProfile {
  if (!row) return DEFAULT_PROFILE;
  const parsed = BrandProfileSchema.safeParse({
    logoUrl: row.logo_url,
    colors: { ...DEFAULT_PROFILE.colors, ...row.colors },
    typography: { ...DEFAULT_PROFILE.typography, ...row.typography },
    style: { ...DEFAULT_PROFILE.style, ...row.style_configuration },
    description: row.company_description,
    tone: row.tone,
  });
  return parsed.success ? parsed.data : DEFAULT_PROFILE;
}

export function brandInput(companyName: string, p: BrandProfile): BrandInput {
  return {
    companyName,
    logoUrl: p.logoUrl ?? null,
    primaryColor: p.colors.primary,
    accentColor: p.colors.accent,
    backgroundColor: p.colors.background,
    textColor: p.colors.text,
    mutedColor: p.colors.muted,
    headingFont: p.typography.heading,
    bodyFont: p.typography.body,
    radius: p.style.radius,
    description: p.description ?? null,
    tone: p.tone ?? null,
  };
}
