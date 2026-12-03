import type { ConsentConfig, DisplayConfig, Theme, WidgetNode, WidgetSpec, WidgetStep, WidgetType } from "./schema";
import { SCHEMA_VERSION } from "./schema";
import { readableTextOn } from "./color";

export interface BrandInput {
  companyName: string;
  logoUrl?: string | null;
  primaryColor?: string;
  backgroundColor?: string;
  textColor?: string;
  mutedColor?: string;
  accentColor?: string;
  headingFont?: string;
  bodyFont?: string;
  radius?: number;
  description?: string | null;
  tone?: string | null;
}

export const DEFAULT_BRAND: Required<Omit<BrandInput, "logoUrl" | "description" | "tone">> = {
  companyName: "Your company",
  primaryColor: "#111111",
  backgroundColor: "#ffffff",
  textColor: "#111111",
  mutedColor: "#6b6b6b",
  accentColor: "#ff5a1f",
  headingFont: "Inter, ui-sans-serif, system-ui, sans-serif",
  bodyFont: "Inter, ui-sans-serif, system-ui, sans-serif",
  radius: 12,
};

export function themeFromBrand(b: BrandInput): Theme {
  const primary = b.primaryColor ?? DEFAULT_BRAND.primaryColor;
  const bg = b.backgroundColor ?? DEFAULT_BRAND.backgroundColor;
  return {
    fontFamily: b.bodyFont ?? DEFAULT_BRAND.bodyFont,
    headingFontFamily: b.headingFont ?? b.bodyFont ?? DEFAULT_BRAND.headingFont,
    primaryColor: primary,
    primaryTextColor: readableTextOn(primary),
    backgroundColor: bg,
    textColor: b.textColor ?? readableTextOn(bg),
    mutedColor: b.mutedColor ?? DEFAULT_BRAND.mutedColor,
    borderColor: readableTextOn(bg) === "#111111" ? "#e5e5e5" : "#333333",
    inputBackground: bg,
    radius: b.radius ?? DEFAULT_BRAND.radius,
    buttonRadius: Math.min(b.radius ?? DEFAULT_BRAND.radius, 10),
  };
}

export function defaultDisplay(type: WidgetType): DisplayConfig {
  return {
    targeting: {
      pages: { mode: "all", rules: [] },
      devices: ["desktop", "tablet", "mobile"],
      traffic: { utmSource: [], utmMedium: [], utmCampaign: [], referrerDomains: [], sources: [], paidParameters: [] },
      visitors: { type: "all", minPageViewsThisSession: 0, minDaysSinceFirstVisit: 0 },
    },
    trigger: {
      type: type === "modal" || type === "fullscreen" ? "delay" : "immediate",
      delaySeconds: 6,
      scrollPercent: 50,
      pageViews: 2,
      mobileFallback: "scroll",
    },
    frequency: {
      type: "once_per_7_days",
      customDays: 14,
      hideAfterSubmit: true,
      hideAfterDismissDays: 7,
    },
  };
}

export const PLACEHOLDER_CONSENT: ConsentConfig = {
  smsDisclosure:
    "By checking the box and submitting, you agree to receive recurring automated text messages at the number provided. Consent is not a condition of purchase. Message frequency varies. Msg & data rates may apply. Reply HELP for help or STOP to cancel.",
  smsCheckboxLabel: "Yes, text me updates.",
  requireEmailCheckbox: false,
};

let seq = 0;
const id = (p: string) => `${p}_${(++seq).toString(36)}`;

const N = {
  heading: (text: string, level: 1 | 2 | 3 = 2, style?: WidgetNode["style"]): WidgetNode => ({ id: id("h"), type: "heading", level, text, style }),
  text: (text: string, style?: WidgetNode["style"]): WidgetNode => ({ id: id("t"), type: "text", text, style }),
  badge: (text: string, style?: WidgetNode["style"]): WidgetNode => ({ id: id("badge"), type: "badge", text, style }),
  input: (key: string, label: string | undefined, placeholder: string, required = true, style?: WidgetNode["style"]): WidgetNode => ({
    id: id(key),
    type: "input",
    field: { key, label, placeholder, required },
    style,
  }),
  submit: (text: string, style?: WidgetNode["style"]): WidgetNode => ({ id: id("submit"), type: "button", text, action: { type: "submit" }, variant: "primary", style }),
  skip: (text: string): WidgetNode => ({ id: id("skip"), type: "button", text, action: { type: "skip" }, variant: "ghost" }),
  close: (text: string): WidgetNode => ({ id: id("close"), type: "button", text, action: { type: "close" }, variant: "secondary" }),
  link: (text: string, href: string): WidgetNode => ({ id: id("link"), type: "button", text, action: { type: "link", href, newTab: true }, variant: "secondary" }),
  smsConsent: (): WidgetNode => ({ id: id("sms_consent"), type: "checkbox", consent: "sms" }),
  disclosure: (): WidgetNode => ({ id: id("disclosure"), type: "consent_disclosure" }),
  image: (src: string, alt: string, style?: WidgetNode["style"]): WidgetNode => ({ id: id("img"), type: "image", src, alt, style }),
  logo: (src: string, alt: string): WidgetNode => ({ id: id("logo"), type: "logo", src, alt, style: { height: 28 } }),
  divider: (): WidgetNode => ({ id: id("div"), type: "divider" }),
  spacer: (h: number): WidgetNode => ({ id: id("sp"), type: "spacer", style: { height: h } }),
  row: (children: WidgetNode[], style?: WidgetNode["style"], mobile?: WidgetNode["style"]): WidgetNode => ({ id: id("row"), type: "row", children, style, mobile }),
  column: (children: WidgetNode[], style?: WidgetNode["style"]): WidgetNode => ({ id: id("col"), type: "column", children, style }),
  progress: (): WidgetNode => ({ id: id("progress"), type: "progress" }),
  countdown: (iso: string): WidgetNode => ({ id: id("countdown"), type: "countdown", targetDate: iso }),
};
export { N as nodes };

function success(heading: string, body: string, extra: WidgetNode[] = []): WidgetStep {
  return {
    id: "success",
    name: "Success",
    kind: "success",
    children: [N.heading(heading, 2), N.text(body), ...extra, N.close("Close")],
  };
}

function base(type: WidgetType, name: string, brand: BrandInput, steps: WidgetStep[], overrides: Partial<WidgetSpec> = {}): WidgetSpec {
  const theme = themeFromBrand(brand);
  const position =
    type === "slide_in" ? "bottom-right" : type === "top_bar" ? "top" : type === "bottom_bar" ? "bottom" : type === "inline" || type === "page" ? "inline" : type === "fullscreen" ? "fullscreen" : type === "floating_button" ? "bottom-right" : "center";
  return {
    schemaVersion: SCHEMA_VERSION,
    type,
    name,
    theme,
    layout: {
      position,
      width: type === "slide_in" || type === "floating_button" ? 380 : type === "top_bar" || type === "bottom_bar" ? 1200 : 480,
      overlayColor: "#0a0a0a",
      overlayOpacity: type === "modal" || type === "fullscreen" ? 0.45 : 0,
      overlayBlur: 0,
      animation: type === "slide_in" ? "slide-up" : "scale",
      closeOnOverlayClick: true,
      showCloseButton: true,
      launcherLabel: type === "floating_button" ? "Get updates by text" : undefined,
    },
    frame: {
      background: theme.backgroundColor,
      padding: type === "top_bar" || type === "bottom_bar" ? [12, 20] : 32,
      borderRadius: type === "top_bar" || type === "bottom_bar" ? 0 : theme.radius,
      shadow: type === "inline" || type === "page" || type === "top_bar" ? "none" : "xl",
      borderWidth: type === "inline" ? 1 : 0,
      borderColor: theme.borderColor,
    },
    frameMobile: type === "top_bar" || type === "bottom_bar" ? undefined : { padding: 24 },
    steps,
    consent: PLACEHOLDER_CONSENT,
    display: defaultDisplay(type),
    ...overrides,
  };
}

export type TemplateKey =
  | "newsletter"
  | "two_step"
  | "dinner"
  | "webinar"
  | "report"
  | "announcement_bar"
  | "inline"
  | "signup_page"
  | "floating";

export const TEMPLATE_LABELS: Record<TemplateKey, string> = {
  newsletter: "SMS newsletter signup",
  two_step: "Two-step email + SMS",
  dinner: "Private dinner invitation",
  webinar: "Webinar slide-in",
  report: "Research report",
  announcement_bar: "Announcement bar",
  inline: "Inline embedded form",
  signup_page: "Hosted signup page",
  floating: "Floating button",
};

export function buildTemplate(key: TemplateKey, brand: BrandInput): WidgetSpec {
  const company = brand.companyName || DEFAULT_BRAND.companyName;
  const accent = brand.accentColor ?? DEFAULT_BRAND.accentColor;
  switch (key) {
    case "newsletter":
      return base("modal", "SMS newsletter", brand, [
        {
          id: "signup",
          name: "Signup",
          kind: "form",
          children: [
            N.badge("The SMS briefing", { color: accent, fontSize: 12, fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.08 }),
            N.heading(`The week in ${company === DEFAULT_BRAND.companyName ? "B2B growth" : company}, by text.`, 2, { fontSize: 28, lineHeight: 1.15, margin: [8, 0, 8, 0] }),
            N.text("One short, useful text a week. Research, events and what we're seeing across the industry. No spam, ever.", { fontSize: 15, lineHeight: 1.5 }),
            N.spacer(8),
            N.input("phone", "Mobile number", "(555) 123-4567"),
            N.smsConsent(),
            N.disclosure(),
            N.submit("Subscribe by text", { width: "100%" }),
          ],
        },
        success("You're almost in.", "Reply Y to the text we just sent to confirm your subscription."),
      ]);
    case "two_step":
      return base("modal", "Two-step signup", brand, [
        {
          id: "email",
          name: "Email",
          kind: "form",
          children: [
            N.progress(),
            N.heading("Get the briefing first.", 2, { fontSize: 26 }),
            N.text("Start with your work email. We'll use it to send you the newsletter archive and keep your profile up to date."),
            N.input("email", undefined, "you@company.com"),
            N.submit("Continue", { width: "100%" }),
          ],
        },
        {
          id: "sms",
          name: "SMS",
          kind: "form",
          optional: true,
          children: [
            N.progress(),
            N.heading("Want it by text, too?", 2, { fontSize: 24 }),
            N.text("Get the highlights as a short weekly text. Optional — you can skip this step."),
            N.input("phone", undefined, "Mobile number"),
            N.smsConsent(),
            N.disclosure(),
            N.submit("Text me updates", { width: "100%" }),
            N.skip("No thanks"),
          ],
        },
        success("You're on the list.", "Thanks — we'll be in touch soon."),
      ]);
    case "dinner": {
      const dark = { ...brand, backgroundColor: "#0e0e0c", textColor: "#f4f1ea", mutedColor: "#a8a29a", primaryColor: "#f4f1ea", headingFont: "Georgia, 'Times New Roman', serif" };
      return base(
        "modal",
        "Private dinner invitation",
        dark,
        [
          {
            id: "invite",
            name: "Invitation",
            kind: "form",
            children: [
              N.text("BY INVITATION", { fontSize: 11, letterSpacing: 0.2, color: "#c9b48a", fontWeight: 600 }),
              N.heading("An evening with the operators shaping B2B growth.", 1, { fontSize: 32, lineHeight: 1.1, fontWeight: 400, margin: [10, 0, 12, 0] }),
              N.text("Twelve seats. One long table. Join us for a private dinner during our next city tour. Get invitations by text before they're announced anywhere else."),
              N.divider(),
              N.row([N.input("first_name", undefined, "First name"), N.input("company", undefined, "Company", false)], { gap: 10 }, { direction: "column" }),
              N.input("phone", undefined, "Mobile number"),
              N.smsConsent(),
              N.disclosure(),
              N.submit("Request an invitation", { width: "100%", background: "#c9b48a", color: "#0e0e0c" }),
            ],
          },
          success("Request received.", "We'll text you when the next dinner opens. Confirm by replying Y."),
        ],
        { frame: { background: "#0e0e0c", padding: 40, borderRadius: 4, shadow: "xl" } },
      );
    }
    case "webinar":
      return base("slide_in", "Webinar reminders", brand, [
        {
          id: "register",
          name: "Register",
          kind: "form",
          children: [
            N.badge("Live webinar · Thursday", { color: accent, fontWeight: 600, fontSize: 12 }),
            N.heading("Pipeline math for 2027", 3, { fontSize: 20, margin: [6, 0, 4, 0] }),
            N.text("Get a text reminder 15 minutes before we go live, plus the recording.", { fontSize: 14 }),
            N.input("phone", undefined, "Mobile number"),
            N.smsConsent(),
            N.disclosure(),
            N.submit("Remind me by text", { width: "100%" }),
          ],
        },
        success("You're set.", "We'll text you before we start."),
      ]);
    case "report":
      return base(
        "modal",
        "Benchmark report",
        brand,
        [
          {
            id: "report",
            name: "Report",
            kind: "form",
            children: [
              N.row(
                [
                  N.column(
                    [
                      N.badge("New research", { color: accent, fontWeight: 600, fontSize: 12 }),
                      N.heading("The 2027 B2B Benchmark Report", 2, { fontSize: 26, lineHeight: 1.15 }),
                      N.text("Be first to get it when it drops — and the three charts everyone will be talking about, by text."),
                      N.input("email", undefined, "Work email"),
                      N.input("phone", undefined, "Mobile number"),
                      N.smsConsent(),
                      N.disclosure(),
                      N.submit("Get early access", { width: "100%" }),
                    ],
                    { flex: 1, gap: 10 },
                  ),
                  N.column(
                    [N.image("https://images.unsplash.com/photo-1551288049-bebda4e38f71?w=640&q=80", "Report cover showing charts", { borderRadius: 8, objectFit: "cover", height: "100%" })],
                    { flex: 1 },
                  ),
                ],
                { gap: 24, align: "stretch" },
                { direction: "column" },
              ),
            ],
          },
          success("You're on the early list.", "We'll text you the moment the report is live.", []),
        ],
        { layout: { ...base("modal", "", brand, []).layout, width: 760 } },
      );
    case "announcement_bar":
      return base(
        "top_bar",
        "Announcement bar",
        brand,
        [
          {
            id: "bar",
            name: "Bar",
            kind: "form",
            children: [
              N.row(
                [
                  N.text("Get our weekly SMS briefing — one text, every Friday.", { fontSize: 14, fontWeight: 500 }),
                  N.input("phone", undefined, "Mobile number", true, { maxWidth: 200 }),
                  N.smsConsent(),
                  N.submit("Subscribe"),
                ],
                { gap: 12, align: "center", justify: "center", wrap: true },
                { direction: "column", align: "stretch" },
              ),
              N.disclosure(),
            ],
          },
          { id: "success", name: "Success", kind: "success", children: [N.text("Thanks! Check your phone to confirm.", { textAlign: "center", fontWeight: 500 })] },
        ],
        { frame: { background: brand.primaryColor ?? DEFAULT_BRAND.primaryColor, color: readableTextOn(brand.primaryColor ?? DEFAULT_BRAND.primaryColor), padding: [10, 16] } },
      );
    case "inline":
      return base("inline", "Inline signup", brand, [
        {
          id: "inline",
          name: "Signup",
          kind: "form",
          children: [
            N.heading("Subscribe to the SMS newsletter", 3, { fontSize: 20 }),
            N.text("A short weekly text with the ideas worth your time."),
            N.row([N.input("phone", undefined, "Mobile number"), N.submit("Subscribe")], { gap: 8, align: "end" }, { direction: "column", align: "stretch" }),
            N.smsConsent(),
            N.disclosure(),
          ],
        },
        success("Check your phone.", "Reply Y to confirm your subscription."),
      ]);
    case "signup_page":
      return base(
        "page",
        "Hosted signup page",
        brand,
        [
          {
            id: "page",
            name: "Signup",
            kind: "form",
            children: [
              ...(brand.logoUrl ? [N.logo(brand.logoUrl, company)] : []),
              N.spacer(12),
              N.heading(`Join the ${company} SMS newsletter`, 1, { fontSize: 36, lineHeight: 1.1 }),
              N.text("Event invitations, research and the occasional strong opinion. Delivered by text, about once a week."),
              N.input("first_name", undefined, "First name", false),
              N.input("email", undefined, "Work email", false),
              N.input("phone", undefined, "Mobile number"),
              N.smsConsent(),
              N.disclosure(),
              N.submit("Subscribe", { width: "100%" }),
            ],
          },
          success("You're almost in.", "Reply Y to the text we just sent to confirm."),
        ],
        { layout: { ...base("page", "", brand, []).layout, width: 520 } },
      );
    case "floating":
      return base("floating_button", "Floating SMS button", brand, [
        {
          id: "panel",
          name: "Panel",
          kind: "form",
          children: [
            N.heading("Get updates by text", 3, { fontSize: 18 }),
            N.input("phone", undefined, "Mobile number"),
            N.smsConsent(),
            N.disclosure(),
            N.submit("Subscribe", { width: "100%" }),
          ],
        },
        success("Almost done.", "Reply Y to confirm."),
      ]);
  }
}
