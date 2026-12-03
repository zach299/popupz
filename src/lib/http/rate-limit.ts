import { db } from "@/lib/db";
import { AppError } from "./errors";

/**
 * Fixed-window rate limiter backed by Postgres (no extra infrastructure).
 * Good enough for beta traffic; swap for Redis/Upstash if volume requires.
 */
export async function rateLimit(key: string, limit: number, windowSeconds: number): Promise<{ allowed: boolean; remaining: number }> {
  const windowStart = new Date(Math.floor(Date.now() / (windowSeconds * 1000)) * windowSeconds * 1000);
  const [row] = await db()<{ count: number }[]>`
    insert into rate_limits (key, window_start, count) values (${key}, ${windowStart}, 1)
    on conflict (key, window_start) do update set count = rate_limits.count + 1
    returning count`;
  const count = row?.count ?? 1;
  if (Math.random() < 0.01) {
    void db()`delete from rate_limits where window_start < now() - interval '1 day'`.catch(() => {});
  }
  return { allowed: count <= limit, remaining: Math.max(0, limit - count) };
}

export async function enforceRateLimit(key: string, limit: number, windowSeconds: number) {
  const r = await rateLimit(key, limit, windowSeconds);
  if (!r.allowed) throw new AppError("rate_limited", "Too many requests. Please slow down.");
}
