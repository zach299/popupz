import { NextResponse, type NextRequest } from "next/server";
import { ZodError, type z } from "zod";
import { randomUUID } from "node:crypto";
import { AppError } from "./errors";
import { logger } from "@/lib/logger";

/**
 * Consistent API envelope:
 *   success: { data, requestId }
 *   error:   { error: { code, message, details? }, requestId }
 */
export function ok<T>(data: T, init?: ResponseInit & { requestId?: string }) {
  const requestId = init?.requestId ?? randomUUID();
  return NextResponse.json({ data, requestId }, { ...init, headers: { ...(init?.headers ?? {}), "x-request-id": requestId } });
}

export function fail(error: unknown, requestId: string = randomUUID(), headers?: HeadersInit) {
  let appError: AppError;
  if (error instanceof AppError) appError = error;
  else if (error instanceof ZodError) {
    appError = new AppError(
      "validation_failed",
      "Some fields are invalid.",
      error.issues.slice(0, 20).map((i) => ({ path: i.path.join("."), message: i.message })),
    );
  } else {
    logger.error("unhandled api error", { requestId, error });
    appError = new AppError("internal", "Something went wrong.");
  }
  return NextResponse.json(
    { error: { code: appError.code, message: appError.message, details: appError.details }, requestId },
    { status: appError.status, headers: { ...(headers as Record<string, string>), "x-request-id": requestId } },
  );
}

type Ctx<P> = { params: Promise<P> };

export function route<P = Record<string, string>>(
  handler: (req: NextRequest, ctx: { params: P; requestId: string }) => Promise<Response>,
  opts: { headers?: HeadersInit } = {},
) {
  return async (req: NextRequest, ctx: Ctx<P>) => {
    const requestId = req.headers.get("x-request-id")?.slice(0, 64) || randomUUID();
    try {
      const params = (await ctx?.params) ?? ({} as P);
      return await handler(req, { params, requestId });
    } catch (err) {
      return fail(err, requestId, opts.headers);
    }
  };
}

export async function readJson<S extends z.ZodType>(req: Request, schema: S, maxBytes = 64_000): Promise<z.infer<S>> {
  const text = await req.text();
  if (text.length > maxBytes) throw new AppError("bad_request", "Request body too large.");
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    throw new AppError("bad_request", "Invalid JSON body.");
  }
  return schema.parse(body);
}

export function clientIp(req: Request) {
  const fwd = req.headers.get("x-forwarded-for");
  return (fwd?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "0.0.0.0").slice(0, 64);
}
