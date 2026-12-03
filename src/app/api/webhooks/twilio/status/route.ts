import type { NextRequest } from "next/server";
import { route } from "@/lib/http/api";
import { verifyTwilioRequest } from "@/lib/sms/webhook";
import { applyStatusEvent } from "@/lib/sms/send";
import { mapTwilioStatus, priceToMicros } from "@/lib/sms/twilio";

export const POST = route(async (req: NextRequest) => {
  const { params } = await verifyTwilioRequest(req);
  if (params.MessageSid) {
    await applyStatusEvent("twilio", {
      providerMessageId: params.MessageSid,
      status: mapTwilioStatus(params.MessageStatus ?? params.SmsStatus),
      errorCode: params.ErrorCode || null,
      priceMicros: priceToMicros(params.Price),
      segments: params.NumSegments ? Number(params.NumSegments) : null,
    });
  }
  return new Response(null, { status: 204 });
});
