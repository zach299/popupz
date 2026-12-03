import type { NextRequest } from "next/server";
import QRCode from "qrcode";
import { db } from "@/lib/db";
import { route } from "@/lib/http/api";
import { notFound } from "@/lib/http/errors";
import { workspaceFromRequest } from "@/lib/workspace/access";
import { signupPageUrl } from "@/lib/signup-pages/service";

/** QR code (SVG or PNG) for a hosted signup page, e.g. for event badges and slides. */
export const GET = route<{ ws: string; id: string }>(async (req: NextRequest, { params }) => {
  const c = await workspaceFromRequest(params.ws);
  const [p] = await db()<{ slug: string }[]>`select slug from signup_pages where widget_id = ${params.id} and workspace_id = ${c.workspace.id}`;
  if (!p) throw notFound("Signup page");
  const url = new URL(signupPageUrl(c.workspace.slug, p.slug));
  url.searchParams.set("utm_source", "qr");
  url.searchParams.set("utm_medium", "offline");
  const format = req.nextUrl.searchParams.get("format") === "png" ? "png" : "svg";
  if (format === "png") {
    const buf = await QRCode.toBuffer(url.toString(), { width: 1024, margin: 2, errorCorrectionLevel: "M" });
    return new Response(new Uint8Array(buf), { headers: { "content-type": "image/png", "content-disposition": `attachment; filename="${p.slug}-qr.png"` } });
  }
  const svg = await QRCode.toString(url.toString(), { type: "svg", margin: 2, errorCorrectionLevel: "M" });
  return new Response(svg, { headers: { "content-type": "image/svg+xml", "cache-control": "private, max-age=300" } });
});
