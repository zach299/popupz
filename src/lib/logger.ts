/**
 * Structured logger with PII scrubbing. Never log message bodies, phone
 * numbers, emails or credentials; this redacts common shapes defensively.
 */
const REDACT_KEYS = /(token|secret|password|authorization|api[_-]?key|credential|phone|email|body|cookie)/i;
const PHONE = /\+?\d[\d\s().-]{8,}\d/g;
const EMAIL = /[^\s@"']+@[^\s@"']+\.[^\s@"']+/g;

function scrub(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[depth]";
  if (value instanceof Error) return { name: value.name, message: scrub(value.message, depth + 1), stack: process.env.NODE_ENV === "production" ? undefined : value.stack };
  if (typeof value === "string") return value.replace(EMAIL, "[email]").replace(PHONE, "[phone]").slice(0, 2000);
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => scrub(v, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = REDACT_KEYS.test(k) ? "[redacted]" : scrub(v, depth + 1);
    return out;
  }
  return value;
}

function emit(level: "debug" | "info" | "warn" | "error", msg: string, meta?: Record<string, unknown>) {
  if (process.env.NODE_ENV === "test" && level !== "error") return;
  const line = JSON.stringify({ level, msg, time: new Date().toISOString(), ...(scrub(meta ?? {}) as object) });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const logger = {
  debug: (msg: string, meta?: Record<string, unknown>) => emit("debug", msg, meta),
  info: (msg: string, meta?: Record<string, unknown>) => emit("info", msg, meta),
  warn: (msg: string, meta?: Record<string, unknown>) => emit("warn", msg, meta),
  error: (msg: string, meta?: Record<string, unknown>) => emit("error", msg, meta),
};
