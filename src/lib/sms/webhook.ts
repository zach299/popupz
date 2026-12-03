import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { AppError } from "@/lib/http/errors";
import { getSecret } from "@/lib/secrets";
import type { TwilioCredentials } from "./twilio";
import { validateTwilioSignature } from "./twilio";

/**
 * Parse and authenticate a Twilio webhook. The signature is computed with the
 * auth token of the account that owns the sender (BYO accounts).
 */
export async function verifyTwilioRequest(req: NextRequest) {
  const raw = await req.text();
  if (raw.length > 64_000) throw new AppError("bad_request", "Payload too large.");
  const form = new URLSearchParams(raw);
  const params: Record<string, string> = {};
  for (const [k, v] of form) params[k] = v;
  const accountSid = params.AccountSid ?? "";
  const [sender] = await db()<{ id: string; workspace_id: string }[]>`
    select id, workspace_id from sms_senders where provider = 'twilio' and provider_account_reference = ${accountSid}
      and (messaging_service_id = ${params.MessagingServiceSid ?? ""} or phone_number = ${params.To ?? ""} or phone_number = ${params.From ?? ""})
    limit 1`;
  if (!sender) throw new AppError("forbidden", "Unknown account.");
  const creds = await getSecret<TwilioCredentials>(sender.workspace_id, "sms_sender", sender.id);
  if (!creds) throw new AppError("forbidden", "Unknown account.");
  // Twilio signs the public URL it called; behind proxies, use the configured base.
  const base = env().TWILIO_WEBHOOK_BASE_URL ?? env().APP_URL;
  const url = new URL(req.nextUrl.pathname + req.nextUrl.search, base).toString();
  // Twilio signs webhooks with the account auth token.
  const okWithMain = validateTwilioSignature(creds.authToken, req.headers.get("x-twilio-signature"), url, params, req.headers.get("x-twilio-webhooks-signature-settings"));
  if (!okWithMain) throw new AppError("forbidden", "Invalid signature.");
  return { params, sender };
}

export const EMPTY_TWIML = '<?xml version="1.0" encoding="UTF-8"?><Response></Response>';
