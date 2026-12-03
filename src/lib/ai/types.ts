export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
  costMicros: number;
  model: string;
  provider: "anthropic" | "mock";
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface CompletionRequest {
  system: string;
  messages: ChatTurn[];
  maxTokens?: number;
  /** Called with text deltas as they stream. */
  onText?: (delta: string) => void;
  signal?: AbortSignal;
}

export interface CompletionResult {
  text: string;
  usage: AiUsage;
  stopReason: string | null;
}

/**
 * The single model interface. Generators (widget design, SMS copy, brand)
 * build prompts and parse output; providers only complete text.
 */
export interface AiProvider {
  readonly name: "anthropic" | "mock";
  complete(req: CompletionRequest): Promise<CompletionResult>;
}

export class AiError extends Error {
  constructor(
    message: string,
    readonly kind: "refusal" | "provider" | "invalid_output" | "quota" | "rate_limited",
  ) {
    super(message);
  }
}
