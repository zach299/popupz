import "server-only";
import { ZodError } from "zod";
import { AppError } from "@/lib/http/errors";
import { logger } from "@/lib/logger";
import { assertCan, workspaceFromRequest, type Permission } from "@/lib/workspace/access";

export type ActionResult<T = null> = { ok: true; data: T } | { ok: false; error: string; code?: string; fieldErrors?: Record<string, string> };

/** Run a server action body, converting errors into a serializable result. */
export async function act<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (err) {
    if (err instanceof AppError) {
      const details = err.details as { fieldErrors?: Record<string, string> } | undefined;
      return { ok: false, error: err.message, code: err.code, fieldErrors: details?.fieldErrors };
    }
    if (err instanceof ZodError) {
      const fieldErrors: Record<string, string> = {};
      for (const i of err.issues) fieldErrors[i.path.join(".")] ??= i.message;
      return { ok: false, error: err.issues[0]?.message ?? "Some fields are invalid.", code: "validation_failed", fieldErrors };
    }
    // Next.js control flow (redirect/notFound) must propagate.
    if (err && typeof err === "object" && "digest" in err && typeof (err as { digest: unknown }).digest === "string" && (err as { digest: string }).digest.startsWith("NEXT_")) throw err;
    logger.error("server action failed", { error: err });
    return { ok: false, error: "Something went wrong. Please try again.", code: "internal" };
  }
}

/** Resolve the workspace from the session (never from client-provided ids) and check a permission. */
export async function ctx(workspaceSlug: string, permission?: Permission) {
  const c = await workspaceFromRequest(workspaceSlug);
  if (permission) assertCan(c, permission);
  return c;
}
