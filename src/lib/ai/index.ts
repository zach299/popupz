import { env } from "@/lib/env";
import { AnthropicProvider } from "./anthropic";
import { MockProvider } from "./mock";
import type { AiProvider } from "./types";

export function aiProvider(): AiProvider {
  const e = env();
  if (e.AI_PROVIDER === "mock") return new MockProvider();
  if (e.AI_PROVIDER === "anthropic" || e.ANTHROPIC_API_KEY) {
    if (!e.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is required when AI_PROVIDER=anthropic");
    return new AnthropicProvider();
  }
  return new MockProvider();
}

export function aiIsMock() {
  return aiProvider().name === "mock";
}
