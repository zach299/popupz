import { NextResponse, type NextRequest } from "next/server";
import { route } from "@/lib/http/api";
import { handleStripeEvent, verifyStripeEvent } from "@/lib/billing/stripe";

export const POST = route(async (req: NextRequest) => {
  const raw = await req.text();
  const event = verifyStripeEvent(raw, req.headers.get("stripe-signature"));
  const r = await handleStripeEvent(event);
  return NextResponse.json({ received: true, duplicate: r.duplicate });
});
