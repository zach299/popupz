import { env, isProduction } from "@/lib/env";
import { AppError } from "./errors";
import { safeEqual } from "@/lib/crypto";

/** Cron endpoints require `Authorization: Bearer $CRON_SECRET` (always in production). */
export function assertCron(req: Request) {
  const secret = env().CRON_SECRET;
  if (!secret) {
    if (isProduction()) throw new AppError("unauthorized", "Cron is not configured.");
    return;
  }
  const header = req.headers.get("authorization") ?? "";
  if (!safeEqual(header, `Bearer ${secret}`)) throw new AppError("unauthorized", "Invalid cron credentials.");
}
