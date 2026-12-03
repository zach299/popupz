export type ProviderMessageStatus =
  | "accepted"
  | "queued"
  | "sending"
  | "sent"
  | "delivered"
  | "undelivered"
  | "failed"
  | "received"
  | "canceled"
  | "unknown";

export interface SendRequest {
  to: string;
  body: string;
  from?: string | null;
  messagingServiceSid?: string | null;
  statusCallbackUrl?: string | null;
}

export interface SendResult {
  providerMessageId: string;
  status: ProviderMessageStatus;
  segments: number | null;
  /** Provider-reported price in USD micros (positive), when available. */
  priceMicros: number | null;
}

export interface MessageLookup {
  providerMessageId: string;
  status: ProviderMessageStatus;
  errorCode: string | null;
  priceMicros: number | null;
  segments: number | null;
}

export interface InboundMessage {
  providerMessageId: string;
  from: string;
  to: string;
  body: string;
  messagingServiceSid: string | null;
  /** Provider-reported opt-out type (Twilio Advanced Opt-Out), if any. */
  optOutType: "STOP" | "START" | "HELP" | null;
}

export interface StatusEvent {
  providerMessageId: string;
  status: ProviderMessageStatus;
  errorCode: string | null;
  priceMicros: number | null;
  segments: number | null;
}

export interface SenderCheck {
  ok: boolean;
  accountName?: string;
  messagingServiceName?: string;
  phoneNumbers: string[];
  /** e.g. VERIFIED / IN_PROGRESS / FAILED (A2P 10DLC campaign status). */
  campaignStatus: string | null;
  usecase: string | null;
  error?: string;
}

/**
 * Provider-independent SMS interface. Twilio is the first implementation;
 * additional providers implement the same contract.
 */
export interface SmsProvider {
  readonly name: "twilio" | "mock";
  send(req: SendRequest): Promise<SendResult>;
  getMessage(providerMessageId: string): Promise<MessageLookup | null>;
  /** Look for a message sent to `to` since `since` with this body (ambiguous-state reconciliation). */
  findRecent(to: string, since: Date, body: string): Promise<MessageLookup | null>;
  checkSender(messagingServiceSid: string | null): Promise<SenderCheck>;
  /** Rough per-segment price estimate in USD micros for US destinations. */
  estimateSegmentCostMicros(): number;
  /** Whether the provider auto-replies to STOP/START/HELP (we must not duplicate). */
  readonly handlesStandardKeywords: boolean;
}

/** Thrown when we cannot know whether the provider accepted the message. */
export class AmbiguousSendError extends Error {}
/** Thrown when the provider definitively rejected the message. */
export class ProviderRejectedError extends Error {
  constructor(
    message: string,
    readonly code: string | null,
    readonly permanent: boolean,
  ) {
    super(message);
  }
}
