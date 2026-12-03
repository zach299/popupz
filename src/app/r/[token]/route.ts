import { NextResponse, type NextRequest } from "next/server";
import { resolveTrackedLink } from "@/lib/campaigns/links";

async function handle(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const dest = await resolveTrackedLink(token, {
    userAgent: req.headers.get("user-agent"),
    purpose: req.headers.get("purpose"),
    secPurpose: req.headers.get("sec-purpose"),
    method: req.method,
  }).catch(() => null);
  if (!dest) return new NextResponse("This link has expired or is invalid.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  return NextResponse.redirect(dest, { status: 302, headers: { "cache-control": "no-store", "referrer-policy": "no-referrer" } });
}

export const GET = handle;
export const HEAD = handle;
