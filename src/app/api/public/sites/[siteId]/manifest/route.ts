import { NextResponse, type NextRequest } from "next/server";
import { route } from "@/lib/http/api";
import { corsHeaders, preflight } from "@/lib/http/cors";
import { siteManifest } from "@/lib/public/widgets";
import { enforceRateLimit } from "@/lib/http/rate-limit";
import { clientIp } from "@/lib/http/api";

export const OPTIONS = preflight;

export const GET = route<{ siteId: string }>(
  async (req: NextRequest, { params }) => {
    await enforceRateLimit(`manifest:${clientIp(req)}`, 300, 60);
    const manifest = await siteManifest(params.siteId, req.nextUrl.searchParams.get("u"));
    const headers = { ...corsHeaders(req.headers.get("origin"), "GET, OPTIONS"), "cache-control": "public, max-age=60, s-maxage=60, stale-while-revalidate=300" };
    if (!manifest) return NextResponse.json({ siteId: params.siteId, widgets: [] }, { status: 404, headers });
    return NextResponse.json(manifest, { headers });
  },
  { headers: { "access-control-allow-origin": "*" } },
);
