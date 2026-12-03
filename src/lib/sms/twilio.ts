import { createHmac, timingSafeEqual } from "node:crypto";
import {
  AmbiguousSendError,
  ProviderRejectedError,
  type MessageLookup,
  type ProviderMessageStatus,
  type SendRequest,
  type SendResult,
  type SenderCheck,
  type SmsProvider,
} from "./provider";

/**
 * Twilio Programmable Messaging adapter (REST API 2010-04-01 + Messaging v1).
 * Endpoints and webhook signing verified against the official `twilio` Node
 * helper library (v6) source. Uses fetch to keep the dependency surface small.
 */
export interface TwilioCredentials {
  accountSid: string;
  /** Auth token, or API key secret when apiKeySid is set. */
  authToken: string;
  apiKeySid?: string;
}

const API = "https://api.twilio.com/2010-04-01";
const MESSAGING = "https://messaging.twilio.com/v1";

// Twilio error codes that are permanent for this recipient.
const PERMANENT_CODES = new Set(["21211", "21408", "21610", "21612", "21614", "21606", "21608", "30003", "30004", "30005", "30006", "30007"]);

export function priceToMicros(price: string | null | undefined): number | null {
  if (price === null || price === undefined || price === "") return null;
  const n = Number(price);
  if (!Number.isFinite(n)) return null;
  // Twilio reports negative prices for charges.
  return Math.round(Math.abs(n) * 1_000_000);
}

export function mapTwilioStatus(s: string | undefined): ProviderMessageStatus {
  switch (s) {
    case "accepted":
    case "scheduled":
      return "accepted";
    case "queued":
      return "queued";
    case "sending":
      return "sending";
    case "sent":
      return "sent";
    case "delivered":
      return "delivered";
    case "undelivered":
      return "undelivered";
    case "failed":
      return "failed";
    case "received":
    case "receiving":
      return "received";
    case "canceled":
      return "canceled";
    default:
      return "unknown";
  }
}

interface TwilioMessage {
  sid: string;
  status: string;
  num_segments: string | null;
  price: string | null;
  error_code: number | null;
  body?: string;
  to?: string;
}

export class TwilioProvider implements SmsProvider {
  readonly name = "twilio" as const;
  readonly handlesStandardKeywords = true;

  constructor(private creds: TwilioCredentials) {}

  private authHeader() {
    const user = this.creds.apiKeySid ?? this.creds.accountSid;
    return `Basic ${Buffer.from(`${user}:${this.creds.authToken}`).toString("base64")}`;
  }

  private async request<T>(url: string, init: RequestInit = {}): Promise<{ status: number; body: T | null }> {
    const res = await fetch(url, {
      ...init,
      headers: { Authorization: this.authHeader(), Accept: "application/json", ...(init.headers ?? {}) },
      signal: init.signal ?? AbortSignal.timeout(15_000),
    });
    const text = await res.text();
    let body: T | null = null;
    try {
      body = text ? (JSON.parse(text) as T) : null;
    } catch {
      body = null;
    }
    return { status: res.status, body };
  }

  async send(req: SendRequest): Promise<SendResult> {
    const form = new URLSearchParams({ To: req.to, Body: req.body });
    if (req.messagingServiceSid) form.set("MessagingServiceSid", req.messagingServiceSid);
    else if (req.from) form.set("From", req.from);
    else throw new ProviderRejectedError("No sender configured", null, true);
    if (req.statusCallbackUrl) form.set("StatusCallback", req.statusCallbackUrl);
    let res: { status: number; body: (TwilioMessage & { code?: number; message?: string }) | null };
    try {
      res = await this.request(`${API}/Accounts/${encodeURIComponent(this.creds.accountSid)}/Messages.json`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
      });
    } catch (err) {
      // Network error / timeout: Twilio may or may not have accepted it.
      throw new AmbiguousSendError(err instanceof Error ? err.message : "network error");
    }
    if (res.status >= 500 || res.status === 0) throw new AmbiguousSendError(`twilio ${res.status}`);
    if (res.status === 429) throw new ProviderRejectedError("Rate limited by Twilio", "20429", false);
    if (res.status >= 400 || !res.body?.sid) {
      const code = res.body?.code ? String(res.body.code) : null;
      throw new ProviderRejectedError(res.body?.message ?? `Twilio rejected the message (${res.status})`, code, code ? PERMANENT_CODES.has(code) : res.status < 500);
    }
    return {
      providerMessageId: res.body.sid,
      status: mapTwilioStatus(res.body.status),
      segments: res.body.num_segments ? Number(res.body.num_segments) : null,
      priceMicros: priceToMicros(res.body.price),
    };
  }

  async getMessage(sid: string): Promise<MessageLookup | null> {
    const res = await this.request<TwilioMessage>(`${API}/Accounts/${encodeURIComponent(this.creds.accountSid)}/Messages/${encodeURIComponent(sid)}.json`);
    if (res.status === 404 || !res.body) return null;
    return {
      providerMessageId: res.body.sid,
      status: mapTwilioStatus(res.body.status),
      errorCode: res.body.error_code ? String(res.body.error_code) : null,
      priceMicros: priceToMicros(res.body.price),
      segments: res.body.num_segments ? Number(res.body.num_segments) : null,
    };
  }

  async findRecent(to: string, since: Date, body: string): Promise<MessageLookup | null> {
    const date = since.toISOString().slice(0, 10);
    const qs = new URLSearchParams({ To: to, "DateSent>": date, PageSize: "50" });
    const res = await this.request<{ messages: TwilioMessage[] }>(`${API}/Accounts/${encodeURIComponent(this.creds.accountSid)}/Messages.json?${qs}`);
    const match = res.body?.messages?.find((m) => m.body === body);
    if (!match) return null;
    return {
      providerMessageId: match.sid,
      status: mapTwilioStatus(match.status),
      errorCode: match.error_code ? String(match.error_code) : null,
      priceMicros: priceToMicros(match.price),
      segments: match.num_segments ? Number(match.num_segments) : null,
    };
  }

  async checkSender(messagingServiceSid: string | null): Promise<SenderCheck> {
    const acct = await this.request<{ friendly_name: string; status: string }>(`${API}/Accounts/${encodeURIComponent(this.creds.accountSid)}.json`);
    if (acct.status === 401 || acct.status === 403) return { ok: false, phoneNumbers: [], campaignStatus: null, usecase: null, error: "Twilio rejected these credentials." };
    if (!acct.body) return { ok: false, phoneNumbers: [], campaignStatus: null, usecase: null, error: `Twilio returned ${acct.status}.` };
    if (!messagingServiceSid) return { ok: true, accountName: acct.body.friendly_name, phoneNumbers: [], campaignStatus: null, usecase: null, error: "Add a Messaging Service SID." };
    const svc = await this.request<{ friendly_name: string }>(`${MESSAGING}/Services/${encodeURIComponent(messagingServiceSid)}`);
    if (!svc.body || svc.status >= 400) return { ok: false, accountName: acct.body.friendly_name, phoneNumbers: [], campaignStatus: null, usecase: null, error: "Messaging Service not found in this account." };
    const numbers = await this.request<{ phone_numbers: { phone_number: string }[] }>(`${MESSAGING}/Services/${encodeURIComponent(messagingServiceSid)}/PhoneNumbers?PageSize=20`);
    const a2p = await this.request<{ compliance: { campaign_status: string; us_app_to_person_usecase: string }[] }>(
      `${MESSAGING}/Services/${encodeURIComponent(messagingServiceSid)}/Compliance/Usa2p?PageSize=20`,
    );
    const campaign = a2p.body?.compliance?.[0];
    return {
      ok: true,
      accountName: acct.body.friendly_name,
      messagingServiceName: svc.body.friendly_name,
      phoneNumbers: numbers.body?.phone_numbers?.map((p) => p.phone_number) ?? [],
      campaignStatus: campaign?.campaign_status ?? null,
      usecase: campaign?.us_app_to_person_usecase ?? null,
    };
  }

  estimateSegmentCostMicros() {
    // Approximate US long-code outbound price + typical carrier fee. Estimates only.
    return 8_300 + 3_000;
  }
}

/**
 * Validate X-Twilio-Signature: HMAC (SHA1 by default) over the full callback
 * URL followed by POST params sorted by key (key+value concatenated), base64.
 * Like the official helper, we also try the URL with and without an explicit
 * port, because reverse proxies change how the URL appears to the app.
 */
export function expectedTwilioSignature(authToken: string, url: string, params: Record<string, string | string[]>, algorithm: "sha1" | "sha256" = "sha1") {
  const data = Object.keys(params)
    .sort()
    .reduce((acc, key) => {
      const v = params[key]!;
      if (Array.isArray(v)) return acc + Array.from(new Set(v)).sort().map((x) => key + x).join("");
      return acc + key + v;
    }, url);
  return createHmac(algorithm, authToken).update(Buffer.from(data, "utf-8")).digest("base64");
}

function urlVariants(url: string) {
  const out = new Set<string>([url]);
  try {
    const u = new URL(url);
    const defaultPort = u.protocol === "https:" ? "443" : "80";
    if (u.port) {
      const noPort = new URL(url);
      noPort.port = "";
      out.add(noPort.toString());
    } else {
      out.add(url.replace(`${u.protocol}//${u.host}`, `${u.protocol}//${u.hostname}:${defaultPort}`));
    }
  } catch {
    /* ignore */
  }
  return [...out];
}

export function validateTwilioSignature(authToken: string, signature: string | null, url: string, params: Record<string, string | string[]>, settingsHeader?: string | null) {
  if (!signature) return false;
  const algo = /algorithm=HMAC_SHA256/i.test(settingsHeader ?? "") ? "sha256" : "sha1";
  return urlVariants(url).some((candidate) => {
    const expected = expectedTwilioSignature(authToken, candidate, params, algo);
    const a = Buffer.from(expected);
    const b = Buffer.from(signature);
    return a.length === b.length && timingSafeEqual(a, b);
  });
}
