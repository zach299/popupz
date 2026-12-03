import { BRAND_SYSTEM_PROMPT, DESIGNER_SYSTEM_PROMPT, SMS_WRITER_SYSTEM_PROMPT } from "./prompts";
import type { AiProvider, CompletionRequest, CompletionResult } from "./types";
import { mockCreate, mockEdit } from "./mock-designer";
import type { BrandInput } from "@/lib/widget/templates";
import type { WidgetSpec } from "@/lib/widget/schema";
import { replaceSmartCharacters } from "@/lib/sms/segments";

function tag(text: string, name: string): string | null {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(text);
  return m ? m[1]!.trim() : null;
}

function respond(text: string, req: CompletionRequest): CompletionResult {
  if (req.onText) {
    // Simulate streaming of the explanation.
    for (const chunk of text.split(/(?<=\s)/)) req.onText(chunk);
  }
  return { text, stopReason: "end_turn", usage: { inputTokens: 0, outputTokens: 0, costMicros: 0, model: "mock-designer", provider: "mock" } };
}

/** Offline provider. Deterministic; used in development without keys and in tests. */
export class MockProvider implements AiProvider {
  readonly name = "mock" as const;

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    const last = req.messages[req.messages.length - 1]?.content ?? "";
    if (req.system === DESIGNER_SYSTEM_PROMPT) {
      const brand = JSON.parse(tag(last, "brand_profile") ?? "{}") as BrandInput;
      const request = tag(last, "request") ?? "";
      const current = tag(last, "current_spec");
      if (last.includes("<validation_errors>")) {
        // Repair request: return the current spec unchanged.
        return respond(`Fixed the specification.\n\`\`\`json\n${current ?? "{}"}\n\`\`\``, req);
      }
      if (request.includes("__mock_invalid__")) {
        return respond("Here is a broken design.\n```json\n{\"schemaVersion\": 1, \"type\": \"nope\"}\n```", req);
      }
      if (current) {
        const spec = JSON.parse(current) as WidgetSpec;
        const { spec: next, changes } = mockEdit(request, spec, brand);
        return respond(`${changes.join(" ")}\n\`\`\`json\n${JSON.stringify(next)}\n\`\`\``, req);
      }
      const { spec, explanation } = mockCreate(request, brand);
      return respond(`${explanation}\n\`\`\`json\n${JSON.stringify(spec)}\n\`\`\``, req);
    }
    if (req.system === SMS_WRITER_SYSTEM_PROMPT) {
      const draft = tag(last, "draft") ?? "";
      const instruction = (tag(last, "instruction") ?? "").toLowerCase();
      const base = replaceSmartCharacters(draft || "New this week: our latest research is live. Read it here: {{link}}");
      let variants: string[];
      if (instruction.includes("short")) variants = [base.split(/(?<=[.!?])\s/)[0] ?? base, base.slice(0, 120)];
      else if (instruction.includes("three") || instruction.includes("alternative")) {
        variants = [base, `Quick one, {{first_name|there}}: ${base.charAt(0).toLowerCase()}${base.slice(1)}`, `${base.replace(/\.$/, "")} - worth 2 minutes of your time.`];
      } else if (instruction.includes("conversational")) variants = [`Hey {{first_name|there}} - ${base.charAt(0).toLowerCase()}${base.slice(1)}`];
      else if (instruction.includes("webinar")) variants = ["Reminder: we go live in 15 minutes. Join here: {{link}}"];
      else if (instruction.includes("event") || instruction.includes("invitation")) variants = ["You're invited: a small dinner with B2B growth leaders next month. Request a seat: {{link}}"];
      else if (instruction.includes("cta")) variants = [`${base.replace(/\s*$/, "")} Read it now: {{link}}`];
      else variants = [base];
      return respond(JSON.stringify({ variants: variants.map((v) => v.trim()).filter(Boolean).slice(0, 3) }), req);
    }
    if (req.system === BRAND_SYSTEM_PROMPT) {
      const signals = JSON.parse(tag(last, "website_signals") ?? "{}") as {
        colors?: string[];
        fonts?: string[];
        description?: string;
        title?: string;
      };
      const colors = signals.colors ?? [];
      const primary = colors[0] ?? "#111111";
      return respond(
        JSON.stringify({
          colors: { primary, accent: colors[1] ?? "#ff5a1f", background: "#ffffff", text: "#111111", muted: "#6b6b6b", secondary: colors.slice(2, 5) },
          typography: {
            heading: signals.fonts?.[0] ? `${signals.fonts[0]}, ui-sans-serif, system-ui, sans-serif` : "Inter, ui-sans-serif, system-ui, sans-serif",
            body: signals.fonts?.[1] ?? signals.fonts?.[0] ? `${signals.fonts?.[1] ?? signals.fonts?.[0]}, ui-sans-serif, system-ui, sans-serif` : "Inter, ui-sans-serif, system-ui, sans-serif",
          },
          style: { radius: 10, buttonStyle: "solid", aesthetic: "Clean and modern" },
          description: signals.description ?? null,
          tone: "Clear, confident and helpful",
        }),
        req,
      );
    }
    return respond("{}", req);
  }
}
