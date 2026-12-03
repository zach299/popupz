/**
 * Per-recipient sending eligibility. Pure function so it can be unit tested
 * and evaluated both when an audience is built AND immediately before each
 * provider submission.
 */
export type IneligibleReason =
  | "no_phone"
  | "deleted"
  | "not_subscribed"
  | "pending_confirmation"
  | "unsubscribed"
  | "suppressed"
  | "unsupported_country"
  | "sender_not_approved"
  | "workspace_paused"
  | "billing_inactive"
  | "daily_limit_reached"
  | "quiet_hours";

export interface EligibilityFacts {
  kind: "marketing" | "confirmation" | "transactional" | "test";
  hasPhone: boolean;
  phoneCountry: string | null | undefined;
  deleted: boolean;
  /** Status of the newsletter subscription the message is for. */
  subscriptionStatus: "subscribed" | "pending" | "unsubscribed" | "none";
  suppressed: boolean;
  senderEligible: boolean;
  /** Test sends may use a sender in test_only mode. */
  senderTestOnly?: boolean;
  workspacePaused: boolean;
  billingActive: boolean;
  dailyLimitReached: boolean;
  withinAllowedHours: boolean;
  /** Test recipients must be verified internal numbers with consent. */
  verifiedTestRecipient?: boolean;
}

export type Eligibility = { eligible: true } | { eligible: false; reason: IneligibleReason; retryable: boolean };

export function checkEligibility(f: EligibilityFacts): Eligibility {
  // Order matters: permanent, consent-related reasons first.
  if (!f.hasPhone) return { eligible: false, reason: "no_phone", retryable: false };
  if (f.deleted) return { eligible: false, reason: "deleted", retryable: false };
  if (f.suppressed) return { eligible: false, reason: "suppressed", retryable: false };
  if (f.phoneCountry !== "US") return { eligible: false, reason: "unsupported_country", retryable: false };
  if (f.kind === "test") {
    if (!f.verifiedTestRecipient) return { eligible: false, reason: "not_subscribed", retryable: false };
  } else if (f.kind === "confirmation") {
    // Only to people who just requested a subscription.
    if (f.subscriptionStatus !== "pending") return { eligible: false, reason: f.subscriptionStatus === "unsubscribed" ? "unsubscribed" : "not_subscribed", retryable: false };
  } else {
    if (f.subscriptionStatus === "unsubscribed") return { eligible: false, reason: "unsubscribed", retryable: false };
    if (f.subscriptionStatus === "pending") return { eligible: false, reason: "pending_confirmation", retryable: false };
    if (f.subscriptionStatus !== "subscribed") return { eligible: false, reason: "not_subscribed", retryable: false };
  }
  if (f.workspacePaused) return { eligible: false, reason: "workspace_paused", retryable: true };
  if (!f.senderEligible && !(f.kind === "test" && f.senderTestOnly)) return { eligible: false, reason: "sender_not_approved", retryable: true };
  if (!f.billingActive && f.kind === "marketing") return { eligible: false, reason: "billing_inactive", retryable: true };
  if (f.dailyLimitReached && f.kind === "marketing") return { eligible: false, reason: "daily_limit_reached", retryable: true };
  if (!f.withinAllowedHours && f.kind === "marketing") return { eligible: false, reason: "quiet_hours", retryable: true };
  return { eligible: true };
}
