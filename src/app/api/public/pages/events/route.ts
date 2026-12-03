import { z } from "zod";
import { NextResponse, type NextRequest } from "next/server";
import { clientIp, readJson, route } from "@/lib/http/api";
import { enforceRateLimit } from "@/lib/http/rate-limit";
import { sha256 } from "@/lib/crypto";
import { recordPageEvent } from "@/lib/signup-pages/service";

const Body = z.object({
  widgetId: z.string().uuid(),
  versionId: z.string().uuid(),
  type: z.enum(["impression", "form_start"]),
  key: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
});

/** View tracking for hosted signup pages. No cookies, no identifiers beyond a per-view random key. */
export const POST = route(async (req: NextRequest) => {
  await enforceRateLimit(`page-events:${sha256(clientIp(req)).slice(0, 24)}`, 60, 60);
  const e = await readJson(req, Body, 2_000);
  await recordPageEvent(e);
  return NextResponse.json({ data: { ok: true } }, { headers: { "cache-control": "no-store" } });
});
