import { NextResponse, type NextRequest } from "next/server";
import { clientIp, readJson, route } from "@/lib/http/api";
import { corsHeaders, preflight } from "@/lib/http/cors";
import { rateLimit } from "@/lib/http/rate-limit";
import { EventsSchema, recordEvents } from "@/lib/public/widgets";

export const OPTIONS = preflight;

export const POST = route(
  async (req: NextRequest) => {
    const headers = corsHeaders(req.headers.get("origin"));
    const limit = await rateLimit(`events:${clientIp(req)}`, 240, 60);
    if (!limit.allowed) return new NextResponse(null, { status: 204, headers });
    const body = await readJson(req, EventsSchema, 16_000);
    await recordEvents(body);
    return new NextResponse(null, { status: 204, headers });
  },
  { headers: { "access-control-allow-origin": "*" } },
);
