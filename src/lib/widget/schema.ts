import { z } from "zod";

/**
 * Widget specification v1.
 *
 * The AI designer and the manual editor both produce this JSON document. It
 * is the ONLY thing rendered on customer websites: there is no path for
 * arbitrary HTML, CSS or JavaScript. Every style property is allowlisted and
 * every value is validated (colors, lengths, URLs).
 *
 * Bump SCHEMA_VERSION and add a migration in ./migrate.ts for breaking changes.
 */
export const SCHEMA_VERSION = 1;

// ---------------------------------------------------------------------------
// Primitive validators
// ---------------------------------------------------------------------------

const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const RGB = /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(?:,\s*(?:0|1|0?\.\d+)\s*)?\)$/;

export const Color = z
  .string()
  .max(40)
  .refine((v) => v === "transparent" || HEX.test(v) || RGB.test(v), "must be a hex/rgb color or transparent");

const LENGTH = /^(?:\d{1,4}(?:\.\d{1,3})?(?:px|%|rem|em|vw|vh)|auto)$/;
/** Pixel number or a CSS length string with an allowlisted unit. */
export const Length = z.union([
  z.number().min(-2000).max(4000),
  z.string().max(16).regex(LENGTH, "invalid length"),
]);

/** Padding/margin: single length or [vertical, horizontal] or [t, r, b, l]. */
export const Spacing = z.union([
  Length,
  z.tuple([Length, Length]),
  z.tuple([Length, Length, Length, Length]),
]);

const SAFE_URL = /^(https:\/\/|http:\/\/|mailto:|tel:|\/)/i;
export const SafeUrl = z
  .string()
  .max(2048)
  .refine((v) => SAFE_URL.test(v.trim()) && !/[\s<>"]/.test(v.trim()), "unsafe or invalid URL");

/** Image sources: https only (or the app's own relative asset paths). */
export const ImageUrl = z
  .string()
  .max(2048)
  .refine((v) => /^(https:\/\/|\/)/i.test(v) && !/[\s<>"'()]/.test(v), "image URLs must be https");

const FONT = /^[A-Za-z0-9 ,'"-]{1,120}$/;
export const FontFamily = z.string().regex(FONT, "invalid font family");

export const Shadow = z.enum(["none", "sm", "md", "lg", "xl"]);

export const StyleSchema = z
  .object({
    color: Color,
    background: Color,
    backgroundImage: ImageUrl,
    backgroundSize: z.enum(["cover", "contain", "auto"]),
    backgroundPosition: z.enum(["center", "top", "bottom", "left", "right"]),
    fontFamily: FontFamily,
    fontSize: z.number().min(8).max(120),
    fontWeight: z.union([z.literal(300), z.literal(400), z.literal(500), z.literal(600), z.literal(700), z.literal(800), z.literal(900)]),
    fontStyle: z.enum(["normal", "italic"]),
    lineHeight: z.number().min(0.8).max(3),
    letterSpacing: z.number().min(-0.2).max(0.5),
    textTransform: z.enum(["none", "uppercase", "lowercase", "capitalize"]),
    textAlign: z.enum(["left", "center", "right"]),
    padding: Spacing,
    margin: Spacing,
    gap: Length,
    width: Length,
    maxWidth: Length,
    minHeight: Length,
    height: Length,
    borderWidth: z.number().min(0).max(12),
    borderColor: Color,
    borderStyle: z.enum(["solid", "dashed", "none"]),
    borderRadius: z.number().min(0).max(999),
    shadow: Shadow,
    direction: z.enum(["row", "column"]),
    align: z.enum(["start", "center", "end", "stretch"]),
    justify: z.enum(["start", "center", "end", "between"]),
    wrap: z.boolean(),
    flex: z.number().min(0).max(12),
    opacity: z.number().min(0.2).max(1),
    objectFit: z.enum(["cover", "contain"]),
    aspectRatio: z.string().regex(/^\d{1,2}\s*\/\s*\d{1,2}$/),
  })
  .partial()
  .strict();
export type WidgetStyle = z.infer<typeof StyleSchema>;

// ---------------------------------------------------------------------------
// Nodes (recursive component tree)
// ---------------------------------------------------------------------------

export const NODE_TYPES = [
  "container",
  "row",
  "column",
  "heading",
  "text",
  "image",
  "logo",
  "button",
  "link",
  "input",
  "checkbox",
  "select",
  "divider",
  "spacer",
  "badge",
  "countdown",
  "close_button",
  "progress",
  "consent_disclosure",
] as const;
export const NodeType = z.enum(NODE_TYPES);
export type NodeType = z.infer<typeof NodeType>;

export const STANDARD_FIELD_KEYS = [
  "email",
  "phone",
  "first_name",
  "last_name",
  "company",
  "job_title",
  "website",
  "country",
] as const;
export const FieldKey = z
  .string()
  .regex(/^(?:email|phone|first_name|last_name|company|job_title|website|country|custom_[a-z0-9_]{1,40})$/, "unknown field key");
export type FieldKey = z.infer<typeof FieldKey>;

export const ButtonAction = z
  .object({
    /**
     * submit — submit this step's fields and continue to the next step
     *          (or the success step when this is the last form step)
     * skip   — continue without submitting (optional steps only)
     * back   — previous step
     * close  — dismiss the widget
     * link   — open a URL
     */
    type: z.enum(["submit", "skip", "back", "close", "link"]),
    href: SafeUrl.optional(),
    newTab: z.boolean().optional(),
  })
  .strict();
export type ButtonAction = z.infer<typeof ButtonAction>;

export const FieldConfig = z
  .object({
    key: FieldKey,
    label: z.string().max(120).optional(),
    placeholder: z.string().max(120).optional(),
    required: z.boolean().optional(),
    options: z.array(z.string().min(1).max(80)).max(50).optional(),
  })
  .strict();

export interface WidgetNode {
  id: string;
  type: NodeType;
  text?: string;
  level?: 1 | 2 | 3;
  src?: string;
  alt?: string;
  href?: string;
  action?: ButtonAction;
  field?: z.infer<typeof FieldConfig>;
  consent?: "sms" | "email";
  targetDate?: string;
  variant?: "primary" | "secondary" | "ghost";
  style?: WidgetStyle;
  mobile?: WidgetStyle;
  children?: WidgetNode[];
}

export const NodeSchema: z.ZodType<WidgetNode> = z.lazy(() =>
  z
    .object({
      id: z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/),
      type: NodeType,
      text: z.string().max(1200).optional(),
      level: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
      src: ImageUrl.optional(),
      alt: z.string().max(200).optional(),
      href: SafeUrl.optional(),
      action: ButtonAction.optional(),
      field: FieldConfig.optional(),
      consent: z.enum(["sms", "email"]).optional(),
      targetDate: z.string().datetime({ offset: true }).optional(),
      variant: z.enum(["primary", "secondary", "ghost"]).optional(),
      style: StyleSchema.optional(),
      mobile: StyleSchema.optional(),
      children: z.array(NodeSchema).max(40).optional(),
    })
    .strict(),
);

export const StepSchema = z
  .object({
    id: z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/),
    name: z.string().max(60),
    kind: z.enum(["form", "success"]),
    /** Optional steps (e.g. the SMS step after email) may be skipped. */
    optional: z.boolean().optional(),
    children: z.array(NodeSchema).max(40),
  })
  .strict();
export type WidgetStep = z.infer<typeof StepSchema>;

// ---------------------------------------------------------------------------
// Display: targeting, triggers, frequency
// ---------------------------------------------------------------------------

export const PageRule = z
  .object({
    op: z.enum(["equals", "contains", "starts_with", "not_contains", "path_equals", "path_starts_with", "not_path_starts_with"]),
    value: z.string().min(1).max(300),
  })
  .strict();
export type PageRule = z.infer<typeof PageRule>;

export const TargetingSchema = z
  .object({
    pages: z
      .object({
        mode: z.enum(["all", "rules"]),
        /** Include rules: any must match. Exclude-style ops (not_*) must all hold. */
        rules: z.array(PageRule).max(30),
      })
      .strict(),
    devices: z.array(z.enum(["desktop", "tablet", "mobile"])).min(1),
    traffic: z
      .object({
        utmSource: z.array(z.string().max(100)).max(20).default([]),
        utmMedium: z.array(z.string().max(100)).max(20).default([]),
        utmCampaign: z.array(z.string().max(100)).max(20).default([]),
        referrerDomains: z.array(z.string().max(253)).max(20).default([]),
        /** Derived source categories; empty = any. */
        sources: z.array(z.enum(["direct", "paid", "organic_search", "social", "referral"])).max(5).default([]),
        /** Query params that identify paid traffic (default gclid, msclkid, li_fat_id, fbclid + utm_medium cpc/paid). */
        paidParameters: z.array(z.string().regex(/^[a-z0-9_]{1,40}$/i)).max(10).default([]),
      })
      .strict(),
    visitors: z
      .object({
        type: z.enum(["all", "new", "returning"]),
        minPageViewsThisSession: z.number().int().min(0).max(100).default(0),
        minDaysSinceFirstVisit: z.number().int().min(0).max(365).default(0),
      })
      .strict(),
  })
  .strict();
export type Targeting = z.infer<typeof TargetingSchema>;

export const TriggerSchema = z
  .object({
    type: z.enum(["immediate", "delay", "scroll", "exit_intent", "click", "page_views", "manual"]),
    delaySeconds: z.number().min(0).max(600).default(5),
    scrollPercent: z.number().min(1).max(100).default(50),
    /** For click triggers: elements with data-signal-open="<value>", or a simple #id / .class selector. */
    clickSelector: z
      .string()
      .regex(/^(?:[#.][A-Za-z][A-Za-z0-9_-]{0,60}|[A-Za-z0-9_-]{1,60})$/)
      .optional(),
    pageViews: z.number().int().min(1).max(50).default(2),
    /**
     * Desktop exit intent relies on mouse movement. On touch devices there is
     * no reliable equivalent; choose an explicit fallback instead.
     */
    mobileFallback: z.enum(["none", "delay", "scroll"]).default("scroll"),
  })
  .strict();
export type Trigger = z.infer<typeof TriggerSchema>;

export const FrequencySchema = z
  .object({
    type: z.enum(["every_page_view", "once_per_session", "once_per_day", "once_per_7_days", "once_per_30_days", "custom"]),
    customDays: z.number().int().min(1).max(365).default(14),
    hideAfterSubmit: z.boolean().default(true),
    hideAfterDismissDays: z.number().int().min(0).max(365).default(7),
  })
  .strict();
export type Frequency = z.infer<typeof FrequencySchema>;

export const DisplaySchema = z
  .object({
    targeting: TargetingSchema,
    trigger: TriggerSchema,
    frequency: FrequencySchema,
  })
  .strict();
export type DisplayConfig = z.infer<typeof DisplaySchema>;

// ---------------------------------------------------------------------------
// Widget
// ---------------------------------------------------------------------------

export const WIDGET_TYPES = [
  "modal",
  "slide_in",
  "fullscreen",
  "top_bar",
  "bottom_bar",
  "floating_button",
  "inline",
  "page",
] as const;
export const WidgetType = z.enum(WIDGET_TYPES);
export type WidgetType = z.infer<typeof WidgetType>;

export const ThemeSchema = z
  .object({
    fontFamily: FontFamily,
    headingFontFamily: FontFamily,
    primaryColor: Color,
    primaryTextColor: Color,
    backgroundColor: Color,
    textColor: Color,
    mutedColor: Color,
    borderColor: Color,
    inputBackground: Color,
    radius: z.number().min(0).max(40),
    buttonRadius: z.number().min(0).max(999),
  })
  .strict();
export type Theme = z.infer<typeof ThemeSchema>;

export const LayoutSchema = z
  .object({
    position: z.enum(["center", "bottom-right", "bottom-left", "top", "bottom", "inline", "fullscreen"]),
    width: z.number().min(240).max(1200),
    overlayColor: Color,
    overlayOpacity: z.number().min(0).max(0.95),
    overlayBlur: z.number().min(0).max(20),
    animation: z.enum(["none", "fade", "slide-up", "scale"]),
    closeOnOverlayClick: z.boolean(),
    showCloseButton: z.boolean(),
    /** For floating_button widgets: the launcher label. */
    launcherLabel: z.string().max(40).optional(),
    /** For inline widgets: CSS id of the host element to mount into. */
    mountId: z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,60}$/).optional(),
  })
  .strict();
export type LayoutConfig = z.infer<typeof LayoutSchema>;

export const ConsentConfigSchema = z
  .object({
    /** Final disclosure text shown with SMS opt-in. Set by policy, never by AI. */
    smsDisclosure: z.string().max(1200),
    smsCheckboxLabel: z.string().max(300),
    privacyUrl: SafeUrl.optional(),
    termsUrl: SafeUrl.optional(),
    /** Email consent is optional and separate from SMS consent. */
    emailCheckboxLabel: z.string().max(300).optional(),
    requireEmailCheckbox: z.boolean().default(false),
  })
  .strict();
export type ConsentConfig = z.infer<typeof ConsentConfigSchema>;

export const WidgetSpecSchema = z
  .object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    type: WidgetType,
    name: z.string().min(1).max(80),
    theme: ThemeSchema,
    layout: LayoutSchema,
    frame: StyleSchema,
    frameMobile: StyleSchema.optional(),
    steps: z.array(StepSchema).min(1).max(6),
    consent: ConsentConfigSchema,
    display: DisplaySchema,
  })
  .strict();
export type WidgetSpec = z.infer<typeof WidgetSpecSchema>;

export function parseSpec(input: unknown) {
  return WidgetSpecSchema.safeParse(input);
}

export function formatIssues(error: z.ZodError, max = 12) {
  return error.issues
    .slice(0, max)
    .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
    .join("\n");
}

/** Walk every node in the spec (depth-first). */
export function walkNodes(nodes: WidgetNode[] | undefined, fn: (node: WidgetNode, parent: WidgetNode | null) => void, parent: WidgetNode | null = null) {
  for (const n of nodes ?? []) {
    fn(n, parent);
    walkNodes(n.children, fn, n);
  }
}

export function stepNodes(step: WidgetStep): WidgetNode[] {
  const out: WidgetNode[] = [];
  walkNodes(step.children, (n) => out.push(n));
  return out;
}
