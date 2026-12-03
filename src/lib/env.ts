import { z } from "zod";

/**
 * Server-side environment. Never import this module from client components.
 * Values are read lazily so that tests can override process.env.
 */
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1),
  APP_URL: z.string().url().default("http://localhost:3000"),
  /** Base URL from which the website SDK is served (CDN in production). */
  WIDGET_CDN_URL: z.string().url().optional(),
  /** Public base URL for hosted signup pages, e.g. https://join.example.com */
  SIGNUP_PAGE_BASE_URL: z.string().url().optional(),
  APP_ENCRYPTION_KEY: z.string().min(32),
  /** Comma-separated older keys, "v1:key,v2:key", for rotation. */
  APP_ENCRYPTION_KEYS_PREVIOUS: z.string().optional(),
  SESSION_SECRET: z.string().min(32),
  SIGNAL_MOCK_MODE: z
    .string()
    .optional()
    .transform((v) => v === "true" || v === "1"),
  ALLOW_DEV_AUTH: z
    .string()
    .optional()
    .transform((v) => v === "true" || v === "1"),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  AI_MODEL: z.string().default("claude-opus-5-5"),
  AI_PROVIDER: z.enum(["anthropic", "mock"]).optional(),
  TWILIO_WEBHOOK_BASE_URL: z.string().url().optional(),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_STARTER_PRICE_ID: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default("Signal <no-reply@example.com>"),
  HUBSPOT_CLIENT_ID: z.string().optional(),
  HUBSPOT_CLIENT_SECRET: z.string().optional(),
  SALESFORCE_CLIENT_ID: z.string().optional(),
  SALESFORCE_CLIENT_SECRET: z.string().optional(),
  CRON_SECRET: z.string().optional(),
  TURNSTILE_SECRET_KEY: z.string().optional(),
  SENTRY_DSN: z.string().optional(),
  PLATFORM_ADMIN_EMAILS: z.string().optional(),
  FEATURE_LIVE_SMS: z
    .string()
    .optional()
    .transform((v) => v === "true" || v === "1"),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;

export function env(): Env {
  if (cached && process.env.NODE_ENV !== "test") return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  cached = parsed.data;
  return cached;
}

export function isProduction() {
  return env().NODE_ENV === "production";
}

/** Dev-only email login (no Supabase). Never enabled in production builds. */
export function devAuthEnabled() {
  const e = env();
  if (e.NODE_ENV === "production") return false;
  return e.ALLOW_DEV_AUTH || !e.NEXT_PUBLIC_SUPABASE_URL;
}

export function supabaseAuthEnabled() {
  const e = env();
  return Boolean(e.NEXT_PUBLIC_SUPABASE_URL && e.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

export function appUrl(path = "") {
  return new URL(path, env().APP_URL).toString();
}
