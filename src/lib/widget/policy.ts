import { contrastRatio } from "./color";
import {
  type ConsentConfig,
  type WidgetNode,
  type WidgetSpec,
  type WidgetStep,
  walkNodes,
} from "./schema";

/**
 * Consent & structural policy applied to EVERY spec before it is saved,
 * previewed or published — regardless of whether it came from the AI, the
 * manual editor or an import. The AI cannot remove, hide or rewrite SMS
 * consent: this function restores it deterministically.
 */

export interface ConsentPolicyInput {
  companyName: string;
  newsletterName: string;
  frequencyLabel: string;
  privacyUrl?: string | null;
  termsUrl?: string | null;
  /** Workspace override of the disclosure template (reviewed by the customer). */
  disclosureTemplate?: string | null;
}

export const DEFAULT_DISCLOSURE_TEMPLATE =
  "By checking the box and submitting, you agree to receive recurring automated text messages from {company} ({newsletter}) at the number provided. Consent is not a condition of purchase. {frequency}. Msg & data rates may apply. Reply HELP for help or STOP to cancel.{links}";

export function buildConsentConfig(input: ConsentPolicyInput, previous?: Partial<ConsentConfig>): ConsentConfig {
  const links = [
    input.termsUrl ? "Terms" : null,
    input.privacyUrl ? "Privacy Policy" : null,
  ].filter(Boolean);
  const linkText = links.length ? ` See our ${links.join(" and ")}.` : "";
  const template = input.disclosureTemplate?.trim() || DEFAULT_DISCLOSURE_TEMPLATE;
  const smsDisclosure = template
    .replaceAll("{company}", input.companyName)
    .replaceAll("{newsletter}", input.newsletterName)
    .replaceAll("{frequency}", input.frequencyLabel.replace(/\.$/, ""))
    .replaceAll("{links}", linkText)
    .slice(0, 1200);
  return {
    smsDisclosure,
    smsCheckboxLabel: `Yes, text me ${input.newsletterName} updates from ${input.companyName}.`.slice(0, 300),
    privacyUrl: input.privacyUrl ?? undefined,
    termsUrl: input.termsUrl ?? undefined,
    emailCheckboxLabel: previous?.emailCheckboxLabel,
    requireEmailCheckbox: previous?.requireEmailCheckbox ?? false,
  };
}

let idCounter = 0;
function newId(prefix: string, used: Set<string>) {
  let id: string;
  do {
    idCounter = (idCounter + 1) % 1_000_000;
    id = `${prefix}_${idCounter.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  } while (used.has(id));
  used.add(id);
  return id;
}

function containsPhone(step: WidgetStep) {
  let found = false;
  walkNodes(step.children, (n) => {
    if (n.type === "input" && n.field?.key === "phone") found = true;
  });
  return found;
}

function hasNode(step: WidgetStep, pred: (n: WidgetNode) => boolean) {
  let found = false;
  walkNodes(step.children, (n) => {
    if (pred(n)) found = true;
  });
  return found;
}

/** Insert `nodes` before the first submit button (searching nested children). */
function insertBeforeSubmit(children: WidgetNode[], nodes: WidgetNode[]): boolean {
  for (let i = 0; i < children.length; i++) {
    const c = children[i]!;
    if (c.type === "button" && c.action?.type === "submit") {
      children.splice(i, 0, ...nodes);
      return true;
    }
    if (c.children && insertBeforeSubmit(c.children, nodes)) return true;
  }
  return false;
}

export interface PolicyReport {
  changes: string[];
}

/**
 * Returns a NEW spec with policy applied. Never mutates the input.
 */
export function applyPolicy(spec: WidgetSpec, consent: ConsentConfig): { spec: WidgetSpec; report: PolicyReport } {
  const out: WidgetSpec = structuredClone(spec);
  const changes: string[] = [];
  out.consent = consent;

  // 1. Unique node ids.
  const used = new Set<string>();
  for (const step of out.steps) {
    walkNodes(step.children, (n) => {
      if (used.has(n.id)) n.id = newId(n.type, used);
      else used.add(n.id);
    });
  }

  // 2. Step ids unique; at least one form step; a success step at the end.
  const stepIds = new Set<string>();
  for (const step of out.steps) {
    if (stepIds.has(step.id)) step.id = newId("step", stepIds);
    stepIds.add(step.id);
  }
  if (!out.steps.some((s) => s.kind === "form")) {
    changes.push("Added a form step.");
    out.steps.unshift({ id: newId("step", stepIds), name: "Signup", kind: "form", children: [] });
  }
  if (!out.steps.some((s) => s.kind === "success")) {
    changes.push("Added a success step.");
    out.steps.push({
      id: newId("step", stepIds),
      name: "Success",
      kind: "success",
      children: [
        { id: newId("heading", used), type: "heading", level: 2, text: "You're subscribed." },
        { id: newId("text", used), type: "text", text: "Thanks for signing up." },
      ],
    });
  }
  // Success steps go last; form steps keep their order.
  out.steps = [...out.steps.filter((s) => s.kind === "form"), ...out.steps.filter((s) => s.kind === "success")];

  for (const step of out.steps) {
    if (step.kind !== "form") continue;

    // 3. Every form step that has inputs needs a submit button.
    const hasInputs = hasNode(step, (n) => n.type === "input" || n.type === "select" || n.type === "checkbox");
    const hasSubmit = hasNode(step, (n) => n.type === "button" && n.action?.type === "submit");
    if (hasInputs && !hasSubmit) {
      changes.push(`Added a submit button to "${step.name}".`);
      step.children.push({ id: newId("button", used), type: "button", text: "Subscribe", action: { type: "submit" }, variant: "primary" });
    }

    // 4. SMS consent: any step collecting a phone number must show an
    //    unchecked SMS opt-in checkbox and the disclosure, before submit.
    if (containsPhone(step)) {
      const missing: WidgetNode[] = [];
      if (!hasNode(step, (n) => n.type === "checkbox" && n.consent === "sms")) {
        missing.push({ id: newId("sms_consent", used), type: "checkbox", consent: "sms" });
        changes.push(`Restored the SMS opt-in checkbox in "${step.name}".`);
      }
      if (!hasNode(step, (n) => n.type === "consent_disclosure")) {
        missing.push({ id: newId("disclosure", used), type: "consent_disclosure" });
        changes.push(`Restored the SMS disclosure in "${step.name}".`);
      }
      if (missing.length && !insertBeforeSubmit(step.children, missing)) step.children.push(...missing);
    }
  }

  // 5. Consent elements must stay visible and legible.
  const background = out.frame.background ?? out.theme.backgroundColor;
  for (const step of out.steps) {
    walkNodes(step.children, (n) => {
      const isConsent = n.type === "consent_disclosure" || (n.type === "checkbox" && n.consent === "sms");
      if (!isConsent) return;
      // Consent checkbox label and disclosure text come from policy only.
      if (n.text !== undefined) delete n.text;
      if (n.field) delete n.field;
      for (const style of [n.style, n.mobile]) {
        if (!style) continue;
        delete style.opacity;
        delete style.height;
        delete style.maxWidth;
        delete style.width;
        if (style.fontSize !== undefined && style.fontSize < 11) style.fontSize = 11;
        if (style.color) {
          const ratio = contrastRatio(style.color, style.background ?? background);
          if (ratio !== null && ratio < 4.5) {
            delete style.color;
            changes.push("Adjusted consent text color for legibility.");
          }
        }
      }
    });
  }

  return { spec: out, report: { changes: Array.from(new Set(changes)) } };
}

/** Field keys collected across all form steps. */
export function collectedFields(spec: WidgetSpec) {
  const keys = new Set<string>();
  for (const step of spec.steps) {
    walkNodes(step.children, (n) => {
      if ((n.type === "input" || n.type === "select") && n.field) keys.add(n.field.key);
    });
  }
  return keys;
}
