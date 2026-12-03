import type { NextRequest } from "next/server";
import { route } from "@/lib/http/api";
import { EMPTY_TWIML, verifyTwilioRequest } from "@/lib/sms/webhook";
import { processInbound } from "@/lib/sms/inbound";

export const POST = route(async (req: NextRequest) => {
  const { params } = await verifyTwilioRequest(req);
  const optOut = (params.OptOutType ?? "").toUpperCase();
  await processInbound("twilio", {
    providerMessageId: params.MessageSid ?? params.SmsSid ?? "",
    from: params.From ?? "",
    to: params.To ?? "",
    body: params.Body ?? "",
    messagingServiceSid: params.MessagingServiceSid ?? null,
    optOutType: optOut === "STOP" || optOut === "START" || optOut === "HELP" ? optOut : null,
  });
  // Twilio Advanced Opt-Out sends STOP/START/HELP replies; we reply with nothing.
  return new Response(EMPTY_TWIML, { headers: { "content-type": "text/xml" } });
});
