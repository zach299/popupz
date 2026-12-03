/**
 * Deterministic mock designer used when no AI provider key is configured and
 * in automated tests. It understands a useful subset of natural-language
 * requests so the builder is fully usable offline. It is clearly labeled as
 * "Mock AI" in the UI.
 */
import type { WidgetNode, WidgetSpec, WidgetStep, WidgetStyle } from "@/lib/widget/schema";
import { walkNodes } from "@/lib/widget/schema";
import { buildTemplate, nodes as N, type BrandInput, type TemplateKey } from "@/lib/widget/templates";
import { readableTextOn } from "@/lib/widget/color";

const COLORS: Record<string, string> = {
  black: "#111111",
  white: "#ffffff",
  red: "#e5484d",
  orange: "#f76b15",
  yellow: "#ffc53d",
  green: "#30a46c",
  teal: "#12a594",
  blue: "#0090ff",
  navy: "#1b2a4a",
  indigo: "#3e63dd",
  purple: "#8e4ec6",
  violet: "#6e56cf",
  pink: "#d6409f",
  gray: "#8b8d98",
  grey: "#8b8d98",
  cream: "#f5f0e6",
  gold: "#c9b48a",
};

function pickTemplate(prompt: string): TemplateKey {
  const p = prompt.toLowerCase();
  if (/two[- ]step|multi[- ]step|email (and|then|\+) sms|email first/.test(p)) return "two_step";
  if (/dinner|invitation|invite|private event|roundtable/.test(p)) return "dinner";
  if (/webinar|livestream|live session|workshop/.test(p)) return "webinar";
  if (/report|benchmark|research|whitepaper|study/.test(p)) return "report";
  if (/announcement bar|top bar|banner|\bbar\b/.test(p)) return "announcement_bar";
  if (/inline|embedded|embed/.test(p)) return "inline";
  if (/signup page|landing page|hosted page|qr/.test(p)) return "signup_page";
  if (/floating|launcher/.test(p)) return "floating";
  return "newsletter";
}

function headingNodes(spec: WidgetSpec): WidgetNode[] {
  const out: WidgetNode[] = [];
  for (const s of spec.steps) walkNodes(s.children, (n) => n.type === "heading" && out.push(n));
  return out;
}

function buttons(spec: WidgetSpec, kind?: string): WidgetNode[] {
  const out: WidgetNode[] = [];
  for (const s of spec.steps) walkNodes(s.children, (n) => n.type === "button" && (!kind || n.action?.type === kind) && out.push(n));
  return out;
}

function colorAfter(p: string, word: string): string | null {
  const re = new RegExp(`(${Object.keys(COLORS).join("|")}|#[0-9a-f]{6})\\s+${word}|${word}\\s+(?:to\\s+)?(?:be\\s+)?(${Object.keys(COLORS).join("|")}|#[0-9a-f]{6})`, "i");
  const m = re.exec(p);
  const c = m?.[1] ?? m?.[2];
  if (!c) return null;
  return c.startsWith("#") ? c : (COLORS[c.toLowerCase()] ?? null);
}

function shorten(text: string, words = 5) {
  const parts = text.replace(/[.!?]+$/, "").split(/\s+/);
  return parts.length <= words ? text : `${parts.slice(0, words).join(" ")}.`;
}

function extractPaths(p: string): string[] {
  return Array.from(p.matchAll(/(?:^|\s)(\/[a-z0-9\-_/]*)/gi)).map((m) => m[1]!.replace(/[.,]$/, ""));
}

function findFormStep(spec: WidgetSpec): WidgetStep {
  return spec.steps.find((s) => s.kind === "form") ?? spec.steps[0]!;
}

function topicFromPrompt(prompt: string): string | null {
  const m = /(?:for|about|promoting|on)\s+(?:our\s+|an?\s+|the\s+)?([a-z0-9][a-z0-9 &'-]{3,48}?)(?:[.,!]|$| with| that| which| popup)/i.exec(prompt);
  return m ? m[1]!.trim() : null;
}

export interface MockDesignResult {
  spec: WidgetSpec;
  explanation: string;
}

export function mockCreate(prompt: string, brand: BrandInput): MockDesignResult {
  const key = pickTemplate(prompt);
  let spec = buildTemplate(key, brand);
  const notes: string[] = [`Started from a ${key.replace("_", " ")} layout using your brand colors and typography.`];
  const topic = topicFromPrompt(prompt);
  if (topic && key === "newsletter" && !/newsletter|sms|signup/i.test(topic)) {
    const h = headingNodes(spec)[0];
    if (h) h.text = `Get ${topic} updates by text.`;
  }
  const edited = mockEdit(prompt, spec, brand, true);
  spec = edited.spec;
  if (edited.changes.length) notes.push(...edited.changes);
  return { spec, explanation: notes.join(" ") };
}

export function mockEdit(prompt: string, current: WidgetSpec, brand: BrandInput, creating = false): { spec: WidgetSpec; changes: string[] } {
  const spec: WidgetSpec = structuredClone(current);
  const p = prompt.toLowerCase();
  const changes: string[] = [];
  const formStep = findFormStep(spec);

  // Widget type changes.
  if (!creating) {
    if (/slide[- ]?in|bottom[- ]right corner|corner popup/.test(p)) {
      spec.type = "slide_in";
      spec.layout.position = /left/.test(p) ? "bottom-left" : "bottom-right";
      spec.layout.overlayOpacity = 0;
      spec.layout.width = Math.min(spec.layout.width, 400);
      spec.layout.animation = "slide-up";
      changes.push("Turned it into a slide-in.");
    } else if (/full[- ]?screen/.test(p)) {
      spec.type = "fullscreen";
      spec.layout.position = "fullscreen";
      changes.push("Made it a full-screen takeover.");
    } else if (/\bmodal\b|center(ed)? popup/.test(p) && spec.type !== "modal") {
      spec.type = "modal";
      spec.layout.position = "center";
      spec.layout.overlayOpacity = 0.45;
      changes.push("Made it a centered modal.");
    }
  }

  // Size.
  if (/half as wide|half the width|50% (narrower|width)/.test(p)) {
    spec.layout.width = Math.max(240, Math.round(spec.layout.width / 2));
    changes.push(`Reduced the width to ${spec.layout.width}px.`);
  } else if (/narrower|smaller|more compact/.test(p)) {
    spec.layout.width = Math.max(240, Math.round(spec.layout.width * 0.8));
    changes.push(`Made it narrower (${spec.layout.width}px).`);
  } else if (/wider|bigger|larger/.test(p)) {
    spec.layout.width = Math.min(1200, Math.round(spec.layout.width * 1.25));
    changes.push(`Made it wider (${spec.layout.width}px).`);
  }

  // Premium / editorial / minimal / dark aesthetics.
  if (/premium|luxur|elegant|high[- ]end|sophisticated/.test(p)) {
    spec.theme.headingFontFamily = "Georgia, 'Times New Roman', serif";
    spec.frame = { ...spec.frame, padding: 44, borderRadius: 6, shadow: "xl" };
    for (const h of headingNodes(spec)) h.style = { ...h.style, fontWeight: 400, letterSpacing: -0.02, lineHeight: 1.1 };
    for (const b of buttons(spec, "submit")) b.style = { ...b.style, letterSpacing: 0.04, textTransform: "uppercase", fontSize: 13 };
    changes.push("Gave it a more premium feel: serif headline, more breathing room and refined button type.");
  }
  if (/editorial/.test(p)) {
    spec.theme.headingFontFamily = "Georgia, 'Times New Roman', serif";
    spec.theme.backgroundColor = "#fbfaf7";
    spec.frame = { ...spec.frame, background: "#fbfaf7", borderRadius: 2, padding: 40 };
    const hasBadge = formStep.children.some((n) => n.type === "badge");
    if (!hasBadge) formStep.children.unshift(N.badge("The Briefing", { fontSize: 11, letterSpacing: 0.18, textTransform: "uppercase", color: spec.theme.mutedColor }));
    changes.push("Restyled it as an editorial newsletter signup with a serif masthead.");
  }
  if (/minimal|simpler|cleaner|less clutter/.test(p)) {
    formStep.children = formStep.children.filter((n) => n.type !== "image" && n.type !== "divider" && n.type !== "spacer");
    spec.frame = { ...spec.frame, shadow: "lg", borderWidth: 0 };
    changes.push("Simplified the layout and removed decorative elements.");
  }
  if (/dark( mode| theme| background)?\b/.test(p) && !/dark(er)? text/.test(p)) {
    spec.theme = { ...spec.theme, backgroundColor: "#0f0f10", textColor: "#f5f5f4", mutedColor: "#a1a1aa", borderColor: "#2a2a2e", inputBackground: "#18181b", primaryColor: brand.accentColor ?? "#f5f5f4" };
    spec.theme.primaryTextColor = readableTextOn(spec.theme.primaryColor);
    spec.frame = { ...spec.frame, background: "#0f0f10" };
    changes.push("Switched to a dark theme.");
  } else if (/light( mode| theme| background)|white background/.test(p)) {
    spec.theme = { ...spec.theme, backgroundColor: "#ffffff", textColor: "#111111", mutedColor: "#6b6b6b", borderColor: "#e5e5e5", inputBackground: "#ffffff" };
    spec.frame = { ...spec.frame, background: "#ffffff" };
    changes.push("Switched to a light theme.");
  }
  if (/rounded|softer corners|round corners/.test(p)) {
    spec.theme.radius = 20;
    spec.theme.buttonRadius = 999;
    spec.frame = { ...spec.frame, borderRadius: 20 };
    changes.push("Rounded the corners.");
  } else if (/square|sharp corners|no radius/.test(p)) {
    spec.theme.radius = 0;
    spec.theme.buttonRadius = 0;
    spec.frame = { ...spec.frame, borderRadius: 0 };
    changes.push("Squared off the corners.");
  }
  if (/our (website'?s )?typography|brand font|our font/.test(p)) {
    spec.theme.fontFamily = brand.bodyFont ?? spec.theme.fontFamily;
    spec.theme.headingFontFamily = brand.headingFont ?? spec.theme.headingFontFamily;
    changes.push("Applied your website's typography.");
  }

  // Button colors.
  const buttonColor = /button/.test(p) ? colorAfter(p, "button") : null;
  if (buttonColor) {
    const textColor = /with (white|black) text|(white|black) text/.exec(p);
    const tc = textColor ? COLORS[(textColor[1] ?? textColor[2])!]! : readableTextOn(buttonColor);
    spec.theme.primaryColor = buttonColor;
    spec.theme.primaryTextColor = tc;
    for (const b of buttons(spec, "submit")) {
      if (b.style) {
        delete b.style.background;
        delete b.style.color;
      }
    }
    changes.push(`Made the button ${Object.entries(COLORS).find(([, v]) => v === buttonColor)?.[0] ?? buttonColor} with ${tc === "#ffffff" ? "white" : "dark"} text.`);
  }
  const bgColor = /background/.test(p) ? colorAfter(p, "background") : null;
  if (bgColor && !/dark|light/.test(p)) {
    spec.theme.backgroundColor = bgColor;
    spec.theme.textColor = readableTextOn(bgColor);
    spec.frame = { ...spec.frame, background: bgColor };
    changes.push("Changed the background color.");
  }

  // Copy.
  if (/shorter headline|headline shorter|shorten the headline|punchier headline/.test(p)) {
    const h = headingNodes(spec)[0];
    if (h?.text) {
      h.text = shorten(h.text, 5);
      changes.push(`Shortened the headline to "${h.text}"`);
    }
  }
  const headlineMatch = /headline (?:to|say|says|should say)\s+["“]?([^"”]+)["”]?/i.exec(prompt);
  if (headlineMatch) {
    const h = headingNodes(spec)[0];
    if (h) {
      h.text = headlineMatch[1]!.trim().slice(0, 140);
      changes.push("Updated the headline.");
    }
  }
  const buttonText = /button (?:text )?(?:to|say|says|should say)\s+["“]?([^"”]+)["”]?/i.exec(prompt);
  if (buttonText) {
    for (const b of buttons(spec, "submit").slice(0, 1)) b.text = buttonText[1]!.trim().slice(0, 40);
    changes.push("Updated the button label.");
  }

  // Structure.
  if (!creating && /two[- ]step|multi[- ]step/.test(p) && spec.steps.filter((s) => s.kind === "form").length < 2) {
    const two = buildTemplate("two_step", brand);
    spec.steps = two.steps;
    changes.push("Split the form into two steps: work email first, then an optional SMS opt-in.");
  }
  if (/add (an )?email( field)?|email field before|ask for (their )?email/.test(p)) {
    const step = spec.steps.find((s) => s.kind === "form" && s.children.some((n) => JSON.stringify(n).includes('"phone"'))) ?? formStep;
    let hasEmail = false;
    walkNodes(step.children, (n) => {
      if (n.field?.key === "email") hasEmail = true;
    });
    if (!hasEmail) {
      const idx = step.children.findIndex((n) => JSON.stringify(n).includes('"key":"phone"'));
      step.children.splice(Math.max(idx, 0), 0, N.input("email", undefined, "Work email"));
      changes.push("Added a work email field before the phone number.");
    }
  }
  if (/(add|ask for|include) (a |their )?(first )?name/.test(p)) {
    let has = false;
    walkNodes(formStep.children, (n) => {
      if (n.field?.key === "first_name") has = true;
    });
    if (!has) {
      const idx = formStep.children.findIndex((n) => n.type === "input");
      formStep.children.splice(Math.max(idx, 0), 0, N.input("first_name", undefined, "First name", false));
      changes.push("Added a first name field.");
    }
  }
  if (/(add|ask for|include) (a |their )?(company|job title)/.test(p)) {
    const key = /job title/.test(p) ? "job_title" : "company";
    const idx = formStep.children.findIndex((n) => n.type === "input");
    formStep.children.splice(Math.max(idx + 1, 0), 0, N.input(key, undefined, key === "company" ? "Company" : "Job title", false));
    changes.push(`Added a ${key.replace("_", " ")} field.`);
  }
  if (/image on the (right|left)|add (an )?image|with an image/.test(p) && !formStep.children.some((n) => n.type === "row" && JSON.stringify(n).includes('"image"'))) {
    const left = /on the left/.test(p);
    const content = N.column(formStep.children, { flex: 1, gap: 12 });
    const img = N.column([N.image("https://images.unsplash.com/photo-1521737604893-d14cc237f11d?w=640&q=80", "People collaborating around a table", { borderRadius: 8, objectFit: "cover", height: "100%", minHeight: 220 })], { flex: 1 });
    formStep.children = [N.row(left ? [img, content] : [content, img], { gap: 24, align: "stretch" }, { direction: "column" })];
    spec.layout.width = Math.max(spec.layout.width, 720);
    changes.push(`Added an image on the ${left ? "left" : "right"} and widened the layout.`);
  }
  if (/success (screen|message|step)|thank[- ]you/.test(p)) {
    const success = spec.steps.find((s) => s.kind === "success");
    const linkMatch = /(https:\/\/[^\s"']+)/.exec(prompt);
    if (success && /link|report|event/.test(p)) {
      const label = /report/.test(p) ? "Read the latest report" : /event/.test(p) ? "See the event details" : "Learn more";
      success.children.splice(success.children.length - 1, 0, N.link(label, linkMatch?.[1] ?? "https://example.com/report"));
      changes.push("Added a link to the success screen.");
    }
  }

  // Targeting.
  const paths = extractPaths(prompt);
  if (paths.length && /(only|show|display)/.test(p) && !/exclude|except|not on|hide on/.test(p)) {
    spec.display.targeting.pages = { mode: "rules", rules: paths.map((v) => ({ op: "path_starts_with" as const, value: v })) };
    changes.push(`Targeted it to ${paths.join(", ")} only.`);
  } else if (paths.length && /exclude|except|not on|hide on/.test(p)) {
    spec.display.targeting.pages = {
      mode: "rules",
      rules: [...spec.display.targeting.pages.rules.filter((r) => !r.op.startsWith("not")), ...paths.map((v) => ({ op: "not_path_starts_with" as const, value: v }))],
    };
    changes.push(`Excluded ${paths.join(", ")}.`);
  } else if (/pricing page/.test(p)) {
    spec.display.targeting.pages = { mode: "rules", rules: [{ op: "path_starts_with", value: "/pricing" }] };
    changes.push("Targeted it to the pricing page only.");
  } else if (/blog pages?|on (the|our) blog/.test(p)) {
    spec.display.targeting.pages = { mode: "rules", rules: [{ op: "path_starts_with", value: "/blog" }] };
    changes.push("Targeted it to blog pages.");
  }
  if (/mobile only|only on mobile/.test(p)) {
    spec.display.targeting.devices = ["mobile"];
    changes.push("Limited it to mobile devices.");
  } else if (/desktop only|only on desktop/.test(p)) {
    spec.display.targeting.devices = ["desktop"];
    changes.push("Limited it to desktop.");
  }
  const delay = /after (\d{1,3}) ?(seconds|secs|s)\b/.exec(p);
  if (delay) {
    spec.display.trigger = { ...spec.display.trigger, type: "delay", delaySeconds: Number(delay[1]) };
    changes.push(`It now appears after ${delay[1]} seconds.`);
  }
  const scroll = /(\d{1,3})\s?% (of the page|scroll)|scroll(?:s|ed)? (\d{1,3})\s?%/.exec(p);
  if (scroll) {
    const pct = Number(scroll[1] ?? scroll[3]);
    spec.display.trigger = { ...spec.display.trigger, type: "scroll", scrollPercent: Math.min(100, Math.max(1, pct)) };
    changes.push(`It now appears after visitors scroll ${pct}% of the page.`);
  }
  if (/exit[- ]intent|leaving the (page|site)|about to leave/.test(p)) {
    spec.display.trigger = { ...spec.display.trigger, type: "exit_intent", mobileFallback: "scroll" };
    changes.push("It now shows on desktop exit intent (mobile falls back to a scroll trigger, since mobile has no true exit intent).");
  }
  if (/immediately|right away|on page load/.test(p)) {
    spec.display.trigger = { ...spec.display.trigger, type: "immediate" };
    changes.push("It now appears immediately.");
  }

  // Generic "<something> style" requests we can't map in mock mode.
  if (!changes.length && !creating) {
    changes.push("Mock AI couldn't map that request to a specific change. Try something like \"make the button black\", \"make it half as wide\", \"add an image on the right\" or \"only show on /pricing\". Connect an Anthropic API key for full natural-language editing.");
  }
  return { spec, changes };
}

export function applyStyleEverywhere(spec: WidgetSpec, type: WidgetNode["type"], style: WidgetStyle) {
  for (const s of spec.steps) walkNodes(s.children, (n) => n.type === type && (n.style = { ...n.style, ...style }));
}
