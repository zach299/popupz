/**
 * Signal widget renderer.
 *
 * Renders a validated WidgetSpec into a ShadowRoot using DOM APIs only:
 *   - text is set with textContent (never innerHTML)
 *   - styles are set through CSSOM from allowlisted, validated values
 *   - URLs are re-checked against an allowlist before use
 *   - nothing outside the shadow root is touched (except focus restoration)
 *
 * This module is shared verbatim by the builder preview (React wrapper) and
 * the production website SDK bundle, so preview and production cannot drift.
 * Keep it dependency-free: `import type` only.
 */
import type { WidgetNode, WidgetSpec, WidgetStep, WidgetStyle } from "../schema";
import { BASE_CSS, SHADOWS } from "./styles";

export type DeviceMode = "desktop" | "tablet" | "mobile";

export interface SubmitPayload {
  stepIndex: number;
  stepId: string;
  /** True when this is the last form step. */
  final: boolean;
  fields: Record<string, string>;
  smsConsent: boolean;
  emailConsent: boolean;
  /** Honeypot value; non-empty means bot. */
  hp: string;
  /** ms between render and submit (bots are fast). */
  elapsedMs: number;
}

export interface SubmitResult {
  ok: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
}

export interface RenderOptions {
  /** Force a device mode (builder preview). Defaults to viewport detection. */
  device?: DeviceMode;
  /** Preview mode renders in-flow inside the canvas instead of position:fixed. */
  preview?: boolean;
  /** Start on a specific step (builder). */
  initialStep?: number;
  /** For floating_button widgets: start opened. */
  startOpen?: boolean;
  onSubmit?: (payload: SubmitPayload) => Promise<SubmitResult>;
  onClose?: (reason: "dismiss" | "complete") => void;
  onImpression?: () => void;
  onFormStart?: () => void;
  onStepChange?: (stepIndex: number) => void;
}

export interface RenderedWidget {
  destroy(): void;
  goToStep(index: number): void;
  update(spec: WidgetSpec, opts?: Partial<RenderOptions>): void;
}

const SAFE_HREF = /^(https?:\/\/|mailto:|tel:|\/)/i;
const SAFE_IMG = /^(https:\/\/|\/)/i;

export function safeHref(v: string | undefined) {
  if (!v) return null;
  const t = v.trim();
  return SAFE_HREF.test(t) && !/[\s<>"]/.test(t) ? t : null;
}

function safeImg(v: string | undefined) {
  if (!v) return null;
  const t = v.trim();
  return SAFE_IMG.test(t) && !/[\s<>"'()]/.test(t) ? t : null;
}

const LENGTH_RE = /^(?:-?\d{1,4}(?:\.\d{1,3})?(?:px|%|rem|em|vw|vh)|auto)$/;
function len(v: number | string | undefined): string | undefined {
  if (v === undefined) return undefined;
  if (typeof v === "number") return Number.isFinite(v) ? `${v}px` : undefined;
  return LENGTH_RE.test(v) ? v : undefined;
}

function spacing(v: WidgetStyle["padding"]): string | undefined {
  if (v === undefined) return undefined;
  if (Array.isArray(v)) {
    const parts = v.map((x) => len(x));
    return parts.every(Boolean) ? parts.join(" ") : undefined;
  }
  return len(v as number | string);
}

const COLOR_RE = /^(?:#[0-9a-fA-F]{3,8}|rgba?\([\d\s.,]+\)|transparent)$/;
function color(v: string | undefined) {
  return v && COLOR_RE.test(v.trim()) ? v.trim() : undefined;
}

const FONT_RE = /^[A-Za-z0-9 ,'"-]{1,120}$/;

const ALIGN: Record<string, string> = { start: "flex-start", center: "center", end: "flex-end", stretch: "stretch", between: "space-between" };

/** Apply an allowlisted style object to an element via CSSOM. */
export function applyStyle(el: HTMLElement, style: WidgetStyle | undefined) {
  if (!style) return;
  const s = el.style;
  const c = color(style.color);
  if (c) s.color = c;
  const bg = color(style.background);
  if (bg) s.backgroundColor = bg;
  const img = safeImg(style.backgroundImage);
  if (img) {
    s.backgroundImage = `url("${img}")`;
    s.backgroundSize = style.backgroundSize ?? "cover";
    s.backgroundPosition = style.backgroundPosition ?? "center";
    s.backgroundRepeat = "no-repeat";
  }
  if (style.fontFamily && FONT_RE.test(style.fontFamily)) s.fontFamily = style.fontFamily;
  if (style.fontSize !== undefined) s.fontSize = `${style.fontSize}px`;
  if (style.fontWeight !== undefined) s.fontWeight = String(style.fontWeight);
  if (style.fontStyle) s.fontStyle = style.fontStyle;
  if (style.lineHeight !== undefined) s.lineHeight = String(style.lineHeight);
  if (style.letterSpacing !== undefined) s.letterSpacing = `${style.letterSpacing}em`;
  if (style.textTransform) s.textTransform = style.textTransform;
  if (style.textAlign) s.textAlign = style.textAlign;
  const pad = spacing(style.padding);
  if (pad) s.padding = pad;
  const mar = spacing(style.margin);
  if (mar) s.margin = mar;
  const gap = len(style.gap);
  if (gap) s.gap = gap;
  const w = len(style.width);
  if (w) s.width = w;
  const mw = len(style.maxWidth);
  if (mw) s.maxWidth = mw;
  const mh = len(style.minHeight);
  if (mh) s.minHeight = mh;
  const h = len(style.height);
  if (h) s.height = h;
  if (style.borderWidth !== undefined) {
    s.borderWidth = `${style.borderWidth}px`;
    s.borderStyle = style.borderStyle ?? "solid";
    s.borderColor = color(style.borderColor) ?? "currentColor";
  } else if (style.borderColor) {
    const bc = color(style.borderColor);
    if (bc) s.borderColor = bc;
  }
  if (style.borderStyle === "none") s.borderStyle = "none";
  if (style.borderRadius !== undefined) s.borderRadius = `${style.borderRadius}px`;
  if (style.shadow) s.boxShadow = SHADOWS[style.shadow] ?? "none";
  if (style.direction) s.flexDirection = style.direction;
  if (style.align) s.alignItems = ALIGN[style.align]!;
  if (style.justify) s.justifyContent = ALIGN[style.justify]!;
  if (style.wrap !== undefined) s.flexWrap = style.wrap ? "wrap" : "nowrap";
  if (style.flex !== undefined) s.flex = `${style.flex} 1 0`;
  if (style.opacity !== undefined) s.opacity = String(style.opacity);
  if (style.objectFit) s.objectFit = style.objectFit;
  if (style.aspectRatio) s.aspectRatio = style.aspectRatio;
}

function stylesFor(node: { style?: WidgetStyle; mobile?: WidgetStyle }, mobile: boolean): WidgetStyle | undefined {
  if (!mobile || !node.mobile) return node.style;
  return { ...(node.style ?? {}), ...node.mobile };
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

const FIELD_META: Record<string, { type: string; autocomplete: string; inputmode?: string; label: string }> = {
  email: { type: "email", autocomplete: "email", inputmode: "email", label: "Email" },
  phone: { type: "tel", autocomplete: "tel", inputmode: "tel", label: "Mobile number" },
  first_name: { type: "text", autocomplete: "given-name", label: "First name" },
  last_name: { type: "text", autocomplete: "family-name", label: "Last name" },
  company: { type: "text", autocomplete: "organization", label: "Company" },
  job_title: { type: "text", autocomplete: "organization-title", label: "Job title" },
  website: { type: "url", autocomplete: "url", inputmode: "url", label: "Website" },
  country: { type: "text", autocomplete: "country-name", label: "Country" },
};

function fieldMeta(key: string) {
  return FIELD_META[key] ?? { type: "text", autocomplete: "off", label: key.replace(/^custom_/, "").replace(/_/g, " ") };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

let instanceCounter = 0;

export function renderWidget(host: ShadowRoot, initialSpec: WidgetSpec, initialOptions: RenderOptions = {}): RenderedWidget {
  const uid = `sg${++instanceCounter}`;
  let spec = initialSpec;
  let opts = initialOptions;
  let stepIndex = Math.min(Math.max(opts.initialStep ?? 0, 0), spec.steps.length - 1);
  let open = spec.type !== "floating_button" || Boolean(opts.startOpen) || Boolean(opts.preview);
  const values: Record<string, string> = {};
  const consents = { sms: false, email: false };
  let formStarted = false;
  let submitting = false;
  let formError = "";
  let fieldErrors: Record<string, string> = {};
  const renderedAt = Date.now();
  let impressionSent = false;
  let timers: number[] = [];
  const previouslyFocused = typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
  let hpValue = "";

  const styleEl = el("style");
  styleEl.textContent = BASE_CSS;
  const root = el("div", "sg-root");
  host.replaceChildren(styleEl, root);

  function isMobile() {
    if (opts.device) return opts.device === "mobile";
    return typeof window !== "undefined" && window.innerWidth < 640;
  }

  function setTheme() {
    const t = spec.theme;
    const s = root.style;
    s.setProperty("--sg-font", FONT_RE.test(t.fontFamily) ? t.fontFamily : "system-ui, sans-serif");
    s.setProperty("--sg-heading-font", FONT_RE.test(t.headingFontFamily) ? t.headingFontFamily : "inherit");
    s.setProperty("--sg-primary", color(t.primaryColor) ?? "#111");
    s.setProperty("--sg-primary-text", color(t.primaryTextColor) ?? "#fff");
    s.setProperty("--sg-bg", color(t.backgroundColor) ?? "#fff");
    s.setProperty("--sg-text", color(t.textColor) ?? "#111");
    s.setProperty("--sg-muted", color(t.mutedColor) ?? "#666");
    s.setProperty("--sg-border", color(t.borderColor) ?? "#e5e5e5");
    s.setProperty("--sg-input-bg", color(t.inputBackground) ?? "#fff");
    s.setProperty("--sg-radius-input", `${Math.min(t.radius, 14)}px`);
    s.setProperty("--sg-radius-btn", `${t.buttonRadius}px`);
  }

  function formSteps() {
    return spec.steps.filter((s) => s.kind === "form");
  }

  function close(reason: "dismiss" | "complete") {
    if (spec.type === "floating_button" && !opts.preview) {
      open = false;
      render();
      opts.onClose?.(reason);
      return;
    }
    if (opts.preview) {
      opts.onClose?.(reason);
      return;
    }
    destroy();
    opts.onClose?.(reason);
    try {
      previouslyFocused?.focus?.();
    } catch {
      /* ignore */
    }
  }

  function goToStep(i: number) {
    stepIndex = Math.min(Math.max(i, 0), spec.steps.length - 1);
    formError = "";
    fieldErrors = {};
    render();
    opts.onStepChange?.(stepIndex);
    focusFirst();
  }

  function nextStepIndex() {
    // Next step in order; the success step is always last.
    return Math.min(stepIndex + 1, spec.steps.length - 1);
  }

  function markStarted() {
    if (!formStarted) {
      formStarted = true;
      opts.onFormStart?.();
    }
  }

  function stepFieldNodes(step: WidgetStep) {
    const out: WidgetNode[] = [];
    const walk = (nodes: WidgetNode[] | undefined) => {
      for (const n of nodes ?? []) {
        if ((n.type === "input" || n.type === "select") && n.field) out.push(n);
        walk(n.children);
      }
    };
    walk(step.children);
    return out;
  }

  function stepHas(step: WidgetStep, pred: (n: WidgetNode) => boolean) {
    let found = false;
    const walk = (nodes: WidgetNode[] | undefined) => {
      for (const n of nodes ?? []) {
        if (pred(n)) found = true;
        walk(n.children);
      }
    };
    walk(step.children);
    return found;
  }

  function validateStep(step: WidgetStep): boolean {
    fieldErrors = {};
    for (const n of stepFieldNodes(step)) {
      const key = n.field!.key;
      const v = (values[key] ?? "").trim();
      const required = n.field!.required ?? (key === "email" || key === "phone");
      if (required && !v) {
        fieldErrors[key] = "This field is required.";
        continue;
      }
      if (v && key === "email" && !EMAIL_RE.test(v)) fieldErrors[key] = "Enter a valid email address.";
      if (v && key === "phone" && v.replace(/\D/g, "").length < 10) fieldErrors[key] = "Enter a valid mobile number.";
    }
    const phone = (values.phone ?? "").trim();
    const hasPhone = stepHas(step, (n) => n.type === "input" && n.field?.key === "phone");
    const hasSmsBox = stepHas(step, (n) => n.type === "checkbox" && n.consent === "sms");
    if (hasPhone && hasSmsBox && phone && !consents.sms) {
      fieldErrors.__sms_consent = "Check the box to subscribe by text.";
    }
    const needsEmailBox = spec.consent.requireEmailCheckbox && stepHas(step, (n) => n.type === "checkbox" && n.consent === "email");
    if (needsEmailBox && (values.email ?? "").trim() && !consents.email) {
      fieldErrors.__email_consent = "Please confirm your email subscription.";
    }
    return Object.keys(fieldErrors).length === 0;
  }

  async function submitStep() {
    const step = spec.steps[stepIndex];
    if (!step || submitting) return;
    if (!validateStep(step)) {
      render();
      focusFirstError();
      return;
    }
    const fields: Record<string, string> = {};
    for (const n of stepFieldNodes(step)) {
      const v = (values[n.field!.key] ?? "").trim();
      if (v) fields[n.field!.key] = v.slice(0, 500);
    }
    const remainingForms = spec.steps.slice(stepIndex + 1).filter((s) => s.kind === "form").length;
    const payload: SubmitPayload = {
      stepIndex: formSteps().indexOf(step),
      stepId: step.id,
      final: remainingForms === 0,
      fields,
      smsConsent: stepHas(step, (n) => n.type === "checkbox" && n.consent === "sms") && consents.sms && Boolean(fields.phone),
      emailConsent: stepHas(step, (n) => n.type === "checkbox" && n.consent === "email") ? consents.email : false,
      hp: hpValue,
      elapsedMs: Date.now() - renderedAt,
    };
    submitting = true;
    formError = "";
    render();
    let result: SubmitResult = { ok: true };
    try {
      if (opts.onSubmit) result = await opts.onSubmit(payload);
    } catch {
      result = { ok: false, error: "Something went wrong. Please try again." };
    }
    submitting = false;
    if (!result.ok) {
      formError = result.error ?? "Something went wrong. Please try again.";
      fieldErrors = result.fieldErrors ?? {};
      render();
      focusFirstError();
      return;
    }
    goToStep(nextStepIndex());
  }

  function handleAction(node: WidgetNode) {
    const action = node.action ?? { type: "submit" as const };
    switch (action.type) {
      case "submit":
        void submitStep();
        return;
      case "skip":
        goToStep(nextStepIndex());
        return;
      case "back":
        goToStep(stepIndex - 1);
        return;
      case "close":
        close(spec.steps[stepIndex]?.kind === "success" ? "complete" : "dismiss");
        return;
      case "link": {
        const href = safeHref(action.href ?? node.href);
        if (href && !opts.preview) {
          if (action.newTab) window.open(href, "_blank", "noopener,noreferrer");
          else window.location.assign(href);
        }
        return;
      }
    }
  }

  function renderNode(node: WidgetNode, mobile: boolean): HTMLElement | null {
    const style = stylesFor(node, mobile);
    let e: HTMLElement;
    switch (node.type) {
      case "container":
      case "column":
      case "row": {
        e = el("div", node.type === "row" ? "sg-row" : node.type === "column" ? "sg-col" : "sg-container");
        for (const child of node.children ?? []) {
          const c = renderNode(child, mobile);
          if (c) e.appendChild(c);
        }
        break;
      }
      case "heading": {
        const level = node.level ?? 2;
        e = el(level === 1 ? "h1" : level === 2 ? "h2" : "h3", `sg-h sg-h${level}`, node.text ?? "");
        if (!root.querySelector(`#${uid}-title`)) e.id = `${uid}-title`;
        break;
      }
      case "text":
        e = el("p", "sg-text", node.text ?? "");
        break;
      case "badge":
        e = el("span", "sg-badge", node.text ?? "");
        break;
      case "image":
      case "logo": {
        const src = safeImg(node.src);
        if (!src) return null;
        const img = el("img", node.type === "logo" ? "sg-logo" : "sg-img");
        img.src = src;
        img.alt = node.alt ?? "";
        img.loading = "lazy";
        img.decoding = "async";
        img.referrerPolicy = "no-referrer";
        e = img;
        break;
      }
      case "button": {
        const b = el("button", `sg-btn sg-btn-${node.variant ?? (node.action?.type === "skip" ? "ghost" : node.action?.type === "submit" ? "primary" : "secondary")}`, node.text ?? "Continue");
        b.type = "button";
        if (node.action?.type === "submit" && submitting) {
          b.disabled = true;
          b.setAttribute("aria-busy", "true");
        }
        b.addEventListener("click", () => handleAction(node));
        e = b;
        break;
      }
      case "link": {
        const href = safeHref(node.href);
        const a = el("a", "sg-text", node.text ?? href ?? "");
        if (href && !opts.preview) {
          a.href = href;
          a.target = "_blank";
          a.rel = "noopener noreferrer";
        }
        a.style.textDecoration = "underline";
        e = a;
        break;
      }
      case "input":
      case "select": {
        if (!node.field) return null;
        const key = node.field.key;
        const meta = fieldMeta(key);
        const wrap = el("div", "sg-field");
        const inputId = `${uid}-${node.id}`;
        const labelText = node.field.label ?? node.field.placeholder ?? meta.label;
        const label = el("label", node.field.label ? "sg-label" : "sg-sr", labelText);
        label.htmlFor = inputId;
        wrap.appendChild(label);
        let control: HTMLInputElement | HTMLSelectElement;
        if (node.type === "select") {
          const sel = el("select", "sg-select");
          const ph = el("option", undefined, node.field.placeholder ?? "Select…");
          ph.value = "";
          sel.appendChild(ph);
          for (const o of node.field.options ?? []) {
            const opt = el("option", undefined, o);
            opt.value = o;
            sel.appendChild(opt);
          }
          sel.value = values[key] ?? "";
          sel.addEventListener("change", () => {
            values[key] = sel.value;
            markStarted();
          });
          control = sel;
        } else {
          const input = el("input", "sg-input");
          input.type = meta.type;
          input.autocomplete = meta.autocomplete as AutoFill;
          if (meta.inputmode) input.inputMode = meta.inputmode;
          input.placeholder = node.field.placeholder ?? "";
          input.value = values[key] ?? "";
          input.maxLength = key === "phone" ? 32 : 254;
          input.addEventListener("input", () => {
            values[key] = input.value;
            markStarted();
          });
          input.addEventListener("keydown", (ev) => {
            if (ev.key === "Enter") {
              ev.preventDefault();
              void submitStep();
            }
          });
          control = input;
        }
        control.id = inputId;
        control.name = key;
        const required = node.field.required ?? (key === "email" || key === "phone");
        if (required) control.setAttribute("aria-required", "true");
        if (fieldErrors[key]) {
          control.setAttribute("aria-invalid", "true");
          control.setAttribute("aria-describedby", `${inputId}-err`);
        }
        applyStyle(control as HTMLElement, style);
        wrap.appendChild(control);
        if (fieldErrors[key]) {
          const err = el("p", "sg-error", fieldErrors[key]);
          err.id = `${inputId}-err`;
          wrap.appendChild(err);
        }
        return wrap;
      }
      case "checkbox": {
        const kind = node.consent;
        const label = el("label", "sg-check");
        const box = el("input");
        box.type = "checkbox";
        // Consent is never pre-checked.
        box.checked = kind === "sms" ? consents.sms : kind === "email" ? consents.email : values[node.field?.key ?? node.id] === "true";
        box.addEventListener("change", () => {
          markStarted();
          if (kind === "sms") consents.sms = box.checked;
          else if (kind === "email") consents.email = box.checked;
          else values[node.field?.key ?? node.id] = box.checked ? "true" : "";
        });
        const text =
          kind === "sms" ? spec.consent.smsCheckboxLabel : kind === "email" ? (spec.consent.emailCheckboxLabel ?? "Email me updates.") : (node.text ?? node.field?.label ?? "");
        label.append(box, el("span", undefined, text));
        const errKey = kind === "sms" ? "__sms_consent" : kind === "email" ? "__email_consent" : null;
        if (errKey && fieldErrors[errKey]) {
          const wrap = el("div", "sg-field");
          box.setAttribute("aria-invalid", "true");
          wrap.append(label, el("p", "sg-error", fieldErrors[errKey]));
          applyStyle(wrap, style);
          return wrap;
        }
        e = label;
        break;
      }
      case "consent_disclosure": {
        const p = el("p", "sg-disclosure");
        p.appendChild(document.createTextNode(spec.consent.smsDisclosure));
        const links: [string, string | undefined][] = [
          ["Terms", spec.consent.termsUrl],
          ["Privacy Policy", spec.consent.privacyUrl],
        ];
        const valid = links.filter(([, u]) => safeHref(u));
        if (valid.length) {
          p.appendChild(document.createTextNode(" "));
          valid.forEach(([label, url], i) => {
            const a = el("a", undefined, label);
            a.href = safeHref(url)!;
            a.target = "_blank";
            a.rel = "noopener noreferrer";
            p.appendChild(a);
            if (i < valid.length - 1) p.appendChild(document.createTextNode(" · "));
          });
        }
        e = p;
        break;
      }
      case "divider":
        e = el("hr", "sg-divider");
        break;
      case "spacer":
        e = el("div");
        e.setAttribute("aria-hidden", "true");
        e.style.height = "12px";
        break;
      case "close_button": {
        const b = el("button", "sg-btn sg-btn-secondary", node.text ?? "Close");
        b.type = "button";
        b.addEventListener("click", () => close("dismiss"));
        e = b;
        break;
      }
      case "progress": {
        e = el("div", "sg-progress");
        const forms = formSteps();
        const current = spec.steps[stepIndex];
        const idx = current ? forms.indexOf(current) : -1;
        e.setAttribute("role", "progressbar");
        e.setAttribute("aria-valuemin", "1");
        e.setAttribute("aria-valuemax", String(forms.length));
        e.setAttribute("aria-valuenow", String(Math.max(idx + 1, 1)));
        forms.forEach((_, i) => {
          const bar = el("span");
          if (i <= idx || current?.kind === "success") bar.className = "on";
          e.appendChild(bar);
        });
        break;
      }
      case "countdown": {
        e = el("div", "sg-countdown");
        const target = node.targetDate ? Date.parse(node.targetDate) : NaN;
        const units: [string, number][] = [
          ["days", 86_400_000],
          ["hrs", 3_600_000],
          ["min", 60_000],
          ["sec", 1000],
        ];
        const cells = units.map(([label]) => {
          const d = el("div");
          const b = el("b", undefined, "0");
          d.append(b, el("small", undefined, label));
          e.appendChild(d);
          return b;
        });
        const tick = () => {
          let remaining = Math.max(0, (Number.isFinite(target) ? target : Date.now()) - Date.now());
          units.forEach(([, ms], i) => {
            const v = Math.floor(remaining / ms);
            remaining -= v * ms;
            cells[i]!.textContent = String(v).padStart(i === 0 ? 1 : 2, "0");
          });
        };
        tick();
        if (typeof window !== "undefined") timers.push(window.setInterval(tick, 1000));
        e.setAttribute("aria-label", "Countdown");
        break;
      }
      default:
        return null;
    }
    applyStyle(e, style);
    if (node.type === "spacer" && style?.height !== undefined) e.style.height = len(style.height) ?? "12px";
    return e;
  }

  function renderStepContent(mobile: boolean) {
    const step = spec.steps[stepIndex]!;
    const container = el("div", "sg-step");
    container.dataset.step = step.id;
    for (const node of step.children) {
      const n = renderNode(node, mobile);
      if (n) container.appendChild(n);
    }
    if (formError) {
      const err = el("p", "sg-form-error", formError);
      err.setAttribute("role", "alert");
      container.appendChild(err);
    }
    // Honeypot (hidden from humans and assistive tech).
    if (step.kind === "form") {
      const hp = el("input", "sg-hp");
      hp.type = "text";
      hp.tabIndex = -1;
      hp.autocomplete = "off";
      hp.name = "company_website_hp";
      hp.setAttribute("aria-hidden", "true");
      hp.value = hpValue;
      hp.addEventListener("input", () => (hpValue = hp.value));
      container.appendChild(hp);
    }
    return container;
  }

  function renderPanel(mobile: boolean) {
    const panel = el("div", "sg-panel");
    const bar = spec.type === "top_bar" || spec.type === "bottom_bar";
    panel.style.maxWidth = bar ? "none" : `${spec.layout.width}px`;
    applyStyle(panel, mobile && spec.frameMobile ? { ...spec.frame, ...spec.frameMobile } : spec.frame);
    if (spec.frame.shadow === undefined && !bar && spec.type !== "inline" && spec.type !== "page") panel.style.boxShadow = SHADOWS.xl!;
    const scroll = el("div", spec.type === "modal" || spec.type === "fullscreen" ? "sg-scroll" : undefined);
    scroll.appendChild(renderStepContent(mobile));
    panel.appendChild(scroll);
    if (spec.layout.showCloseButton && spec.type !== "inline" && spec.type !== "page") {
      const x = el("button", "sg-close", "×");
      x.type = "button";
      x.setAttribute("aria-label", "Close");
      x.addEventListener("click", () => close(spec.steps[stepIndex]?.kind === "success" ? "complete" : "dismiss"));
      panel.appendChild(x);
      if (bar) panel.style.paddingRight = "48px";
    }
    return panel;
  }

  function render() {
    for (const t of timers) clearInterval(t);
    timers = [];
    setTheme();
    const mobile = isMobile();
    root.replaceChildren();
    const anim = spec.layout.animation !== "none" ? `sg-anim-${spec.layout.animation}` : "";
    const type = spec.type;
    const preview = Boolean(opts.preview);

    if (type === "floating_button" && !open) {
      const wrap = el("div", preview ? "" : `sg-fixed sg-pos-${spec.layout.position === "bottom-left" ? "bottom-left" : "bottom-right"}`);
      const launcher = el("button", "sg-launcher", spec.layout.launcherLabel ?? "Subscribe");
      launcher.type = "button";
      launcher.setAttribute("aria-haspopup", "dialog");
      launcher.addEventListener("click", () => {
        open = true;
        render();
        sendImpression();
        focusFirst();
      });
      wrap.appendChild(launcher);
      root.appendChild(wrap);
      return;
    }

    const panel = renderPanel(mobile);
    panel.setAttribute("role", type === "inline" || type === "page" ? "region" : "dialog");
    const title = panel.querySelector(".sg-h");
    if (title?.id) panel.setAttribute("aria-labelledby", title.id);
    else panel.setAttribute("aria-label", spec.name);

    if (type === "modal" || type === "fullscreen") {
      panel.setAttribute("aria-modal", "true");
      const overlay = el("div", `sg-overlay ${type === "fullscreen" ? "sg-fullscreen" : ""} ${anim ? "sg-anim-fade" : ""}`);
      if (preview) {
        overlay.style.position = "absolute";
      }
      const backdrop = el("div", "sg-backdrop");
      const oc = color(spec.layout.overlayColor) ?? "#000";
      backdrop.style.backgroundColor = oc;
      backdrop.style.opacity = String(spec.layout.overlayOpacity);
      if (spec.layout.overlayBlur > 0) backdrop.style.backdropFilter = `blur(${spec.layout.overlayBlur}px)`;
      if (spec.layout.closeOnOverlayClick) backdrop.addEventListener("click", () => close("dismiss"));
      overlay.appendChild(backdrop);
      if (anim) panel.classList.add(anim);
      if (type === "fullscreen") panel.style.maxWidth = "none";
      overlay.appendChild(panel);
      root.appendChild(overlay);
    } else if (type === "slide_in" || type === "floating_button") {
      const pos = spec.layout.position === "bottom-left" ? "bottom-left" : "bottom-right";
      const wrap = el("div", preview ? "" : `sg-fixed sg-pos-${pos}`);
      wrap.style.width = mobile ? (preview ? "100%" : "calc(100vw - 24px)") : `${spec.layout.width}px`;
      wrap.style.maxWidth = "calc(100vw - 24px)";
      if (!preview && mobile) {
        wrap.style.right = "12px";
        wrap.style.left = "12px";
        wrap.style.bottom = "12px";
      }
      if (anim) panel.classList.add(anim);
      wrap.appendChild(panel);
      root.appendChild(wrap);
    } else if (type === "top_bar" || type === "bottom_bar") {
      const wrap = el("div", preview ? "" : `sg-fixed sg-pos-${type === "top_bar" ? "top" : "bottom"}`);
      panel.classList.add("sg-bar");
      if (anim) panel.classList.add("sg-anim-fade");
      wrap.appendChild(panel);
      root.appendChild(wrap);
    } else {
      panel.classList.add(type === "page" ? "sg-page" : "sg-inline");
      root.appendChild(panel);
    }
    sendImpression();
  }

  function sendImpression() {
    if (impressionSent || !open) return;
    impressionSent = true;
    opts.onImpression?.();
  }

  function focusFirst() {
    if (spec.type === "inline" || spec.type === "page" || spec.type === "top_bar" || spec.type === "bottom_bar" || opts.preview) return;
    queueMicrotask(() => {
      const target = root.querySelector<HTMLElement>("input:not(.sg-hp), select, button.sg-btn");
      target?.focus({ preventScroll: true });
    });
  }

  function focusFirstError() {
    queueMicrotask(() => root.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus({ preventScroll: true }));
  }

  function onKey(ev: KeyboardEvent) {
    if (!open || opts.preview) return;
    if (ev.key === "Escape" && (spec.type === "modal" || spec.type === "fullscreen" || spec.type === "slide_in" || spec.type === "floating_button")) {
      close("dismiss");
    }
    if (ev.key === "Tab" && (spec.type === "modal" || spec.type === "fullscreen")) {
      const focusables = Array.from(root.querySelectorAll<HTMLElement>("input:not(.sg-hp), select, button, a[href]")).filter((x) => !x.hasAttribute("disabled"));
      if (!focusables.length) return;
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const active = host.activeElement as HTMLElement | null;
      if (ev.shiftKey && active === first) {
        ev.preventDefault();
        last.focus();
      } else if (!ev.shiftKey && active === last) {
        ev.preventDefault();
        first.focus();
      }
    }
  }

  let lastMobile = isMobile();
  function onResize() {
    const m = isMobile();
    if (m !== lastMobile) {
      lastMobile = m;
      render();
    }
  }

  if (typeof window !== "undefined") {
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onResize);
  }

  function destroy() {
    for (const t of timers) clearInterval(t);
    timers = [];
    if (typeof window !== "undefined") {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onResize);
    }
    host.replaceChildren();
  }

  render();
  focusFirst();

  return {
    destroy,
    goToStep,
    update(nextSpec, nextOpts) {
      spec = nextSpec;
      opts = { ...opts, ...(nextOpts ?? {}) };
      if (nextOpts?.initialStep !== undefined) stepIndex = nextOpts.initialStep;
      stepIndex = Math.min(stepIndex, spec.steps.length - 1);
      if (spec.type !== "floating_button" || opts.preview) open = true;
      render();
    },
  };
}
