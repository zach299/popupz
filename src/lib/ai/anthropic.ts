import Anthropic from "@anthropic-ai/sdk";
import { env } from "@/lib/env";
import { AiError, type AiProvider, type CompletionRequest, type CompletionResult } from "./types";

/** USD micros per token, by model (input, output). Update with pricing changes. */
const PRICING: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
  "claude-fable-5-2": [8, 40],
};

export function estimateCostMicros(model: string, input: number, output: number) {
  const [i, o] = PRICING[model] ?? PRICING["claude-opus-5-5"]!;
  return Math.round(input * i + output * o);
}

export class AnthropicProvider implements AiProvider {
  readonly name = "anthropic" as const;
  private client: Anthropic;

  constructor(
    apiKey = env().ANTHROPIC_API_KEY,
    private model = env().AI_MODEL,
  ) {
    this.client = new Anthropic({ apiKey, maxRetries: 2, timeout: 120_000 });
  }

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    try {
      const stream = this.client.beta.messages.stream(
        {
          model: this.model,
          max_tokens: req.maxTokens ?? 16000,
          // Stable system prompt -> cacheable prefix.
          system: [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }],
          messages: req.messages.map((m) => ({ role: m.role, content: m.content })),
          output_config: { effort: (process.env.AI_EFFORT as "low" | "medium" | "high" | undefined) ?? "medium" },
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
        },
        { signal: req.signal },
      );
      if (req.onText) stream.on("text", (delta) => req.onText!(delta));
      const message = await stream.finalMessage();
      if (message.stop_reason === "refusal") {
        throw new AiError("The AI declined this request. Try rephrasing it.", "refusal");
      }
      const text = message.content
        .filter((b): b is Extract<typeof b, { type: "text" }> => b.type === "text")
        .map((b) => b.text)
        .join("");
      const input = (message.usage.input_tokens ?? 0) + (message.usage.cache_creation_input_tokens ?? 0) + (message.usage.cache_read_input_tokens ?? 0);
      const output = message.usage.output_tokens ?? 0;
      return {
        text,
        stopReason: message.stop_reason,
        usage: { inputTokens: input, outputTokens: output, costMicros: estimateCostMicros(this.model, input, output), model: message.model, provider: "anthropic" },
      };
    } catch (err) {
      if (err instanceof AiError) throw err;
      if (err instanceof Anthropic.RateLimitError) throw new AiError("The AI service is busy. Please try again in a moment.", "rate_limited");
      if (err instanceof Anthropic.APIError) throw new AiError(`AI provider error (${err.status ?? "network"}).`, "provider");
      throw new AiError("AI provider unavailable.", "provider");
    }
  }
}
