import { describe, expect, it } from "vitest";
import { parseSpec, walkNodes, type WidgetSpec } from "@/lib/widget/schema";
import { applyPolicy, buildConsentConfig } from "@/lib/widget/policy";
import { buildTemplate, TEMPLATE_LABELS, type TemplateKey } from "@/lib/widget/templates";

const consent = buildConsentConfig({
  companyName: "Northwind",
  newsletterName: "The Northwind Brief",
  frequencyLabel: "Up to 4 msgs/month",
  privacyUrl: "https://northwind.example/privacy",
  termsUrl: "https://northwind.example/terms",
});

describe("widget templates", () => {
  for (const key of Object.keys(TEMPLATE_LABELS) as TemplateKey[]) {
    it(`${key} validates after policy`, () => {
      const spec = applyPolicy(buildTemplate(key, { companyName: "Northwind" }), consent).spec;
      const parsed = parseSpec(spec);
      if (!parsed.success) throw new Error(JSON.stringify(parsed.error.issues.slice(0, 3)));
      expect(parsed.success).toBe(true);
    });
  }
});

describe("schema safety", () => {
  const good = () => applyPolicy(buildTemplate("newsletter", { companyName: "N" }), consent).spec;

  it("rejects javascript: URLs", () => {
    const s = good() as WidgetSpec;
    s.steps[0]!.children.push({ id: "bad", type: "button", text: "x", action: { type: "link", href: "javascript:alert(1)" } });
    expect(parseSpec(s).success).toBe(false);
  });

  it("rejects unknown style properties (no arbitrary CSS)", () => {
    const s = good() as unknown as { frame: Record<string, unknown> };
    s.frame.position = "absolute";
    expect(parseSpec(s).success).toBe(false);
  });

  it("rejects CSS injection in colors", () => {
    const s = good();
    s.frame.background = "red; background-image: url(https://evil)";
    expect(parseSpec(s).success).toBe(false);
  });

  it("rejects unknown node types and html/script fields", () => {
    const s = good() as unknown as { steps: { children: unknown[] }[] };
    s.steps[0]!.children.push({ id: "x", type: "script", text: "alert(1)" });
    expect(parseSpec(s).success).toBe(false);
    const s2 = good() as unknown as { steps: { children: unknown[] }[] };
    s2.steps[0]!.children.push({ id: "y", type: "text", html: "<img onerror=alert(1)>" });
    expect(parseSpec(s2).success).toBe(false);
  });

  it("rejects non-https image sources", () => {
    const s = good();
    s.steps[0]!.children.push({ id: "img", type: "image", src: "http://insecure.example/a.png" });
    expect(parseSpec(s).success).toBe(false);
  });
});

describe("consent policy", () => {
  it("restores removed SMS consent checkbox and disclosure", () => {
    const spec = buildTemplate("newsletter", { companyName: "N" });
    spec.steps[0]!.children = spec.steps[0]!.children.filter((n) => n.type !== "checkbox" && n.type !== "consent_disclosure");
    const { spec: fixed, report } = applyPolicy(spec, consent);
    const types: string[] = [];
    walkNodes(fixed.steps[0]!.children, (n) => types.push(n.type));
    expect(types).toContain("checkbox");
    expect(types).toContain("consent_disclosure");
    expect(report.changes.length).toBeGreaterThan(0);
    // inserted before the submit button
    expect(types.indexOf("consent_disclosure")).toBeLessThan(types.indexOf("button"));
  });

  it("overrides AI-authored consent text and hiding styles", () => {
    const spec = buildTemplate("newsletter", { companyName: "N" });
    spec.consent.smsDisclosure = "You agree to everything.";
    walkNodes(spec.steps[0]!.children, (n) => {
      if (n.type === "consent_disclosure") n.style = { opacity: 0.2, fontSize: 6, color: "#ffffff" };
    });
    const { spec: fixed } = applyPolicy(spec, consent);
    expect(fixed.consent.smsDisclosure).toContain("Reply HELP for help or STOP to cancel");
    expect(fixed.consent.smsDisclosure).toContain("Northwind");
    walkNodes(fixed.steps[0]!.children, (n) => {
      if (n.type === "consent_disclosure") {
        expect(n.style?.opacity).toBeUndefined();
        expect(n.style?.fontSize).toBeGreaterThanOrEqual(11);
        expect(n.style?.color).toBeUndefined();
      }
    });
  });

  it("adds a success step when missing", () => {
    const spec = buildTemplate("newsletter", { companyName: "N" });
    spec.steps = spec.steps.filter((s) => s.kind === "form");
    const { spec: fixed } = applyPolicy(spec, consent);
    expect(fixed.steps.at(-1)!.kind).toBe("success");
  });

  it("does not mutate its input", () => {
    const spec = buildTemplate("newsletter", { companyName: "N" });
    const before = JSON.stringify(spec);
    applyPolicy(spec, consent);
    expect(JSON.stringify(spec)).toBe(before);
  });
});
