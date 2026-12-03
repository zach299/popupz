import { randomBytes } from "node:crypto";
import type { MessageLookup, SendRequest, SendResult, SenderCheck, SmsProvider } from "./provider";

/**
 * Development-only SMS provider. Never contacts a carrier. Messages are
 * "accepted" immediately; delivery receipts are simulated by a background job.
 * Numbers ending in 0000 simulate a permanent failure (Twilio 30003-like).
 * The UI labels everything sent through this provider as MOCK.
 */
const sent = new Map<string, { to: string; body: string; at: number }>();

export class MockSmsProvider implements SmsProvider {
  readonly name = "mock" as const;
  readonly handlesStandardKeywords = false;

  async send(req: SendRequest): Promise<SendResult> {
    if (process.env.NODE_ENV === "production" && process.env.SIGNAL_MOCK_MODE !== "true") {
      throw new Error("Mock SMS provider is disabled in production");
    }
    const sid = `SMmock${randomBytes(14).toString("hex")}`;
    sent.set(sid, { to: req.to, body: req.body, at: Date.now() });
    return { providerMessageId: sid, status: "accepted", segments: null, priceMicros: null };
  }

  async getMessage(sid: string): Promise<MessageLookup | null> {
    const m = sent.get(sid);
    if (!m) return null;
    return { providerMessageId: sid, status: m.to.endsWith("0000") ? "undelivered" : "delivered", errorCode: m.to.endsWith("0000") ? "30003" : null, priceMicros: 7_900, segments: null };
  }

  async findRecent(to: string, since: Date, body: string): Promise<MessageLookup | null> {
    for (const [sid, m] of sent) {
      if (m.to === to && m.body === body && m.at >= since.getTime()) return this.getMessage(sid);
    }
    return null;
  }

  async checkSender(): Promise<SenderCheck> {
    return { ok: true, accountName: "Mock account", messagingServiceName: "Mock messaging service", phoneNumbers: ["+15005550006"], campaignStatus: "MOCK", usecase: "MIXED" };
  }

  estimateSegmentCostMicros() {
    return 7_900;
  }
}
