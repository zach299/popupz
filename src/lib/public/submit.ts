import { NextResponse, type NextRequest } from "next/server";
import { clientIp, readJson } from "@/lib/http/api";
import { corsHeaders } from "@/lib/http/cors";
import { enforceRateLimit } from "@/lib/http/rate-limit";
import { captureSubmission, SubmissionSchema } from "@/lib/audience/capture";
import { sha256 } from "@/lib/crypto";

/** Shared handler for SDK and hosted-page submissions. */
export async function handleSubmit(req: NextRequest, channel: "widget" | "signup_page", requestId: string) {
  const ip = clientIp(req);
  await enforceRateLimit(`submit:ip:${sha256(ip).slice(0, 24)}`, 20, 60);
  const input = await readJson(req, SubmissionSchema, 16_000);
  await enforceRateLimit(`submit:widget:${input.widgetId}`, 600, 60);
  const result = await captureSubmission(input, { ip, origin: req.headers.get("origin"), userAgent: req.headers.get("user-agent"), channel });
  return NextResponse.json(
    { data: { ok: true, pendingConfirmation: result.pendingConfirmation }, requestId },
    { headers: { ...corsHeaders(req.headers.get("origin")), "cache-control": "no-store" } },
  );
}
