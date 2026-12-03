/** Plan catalog. Prices in cents; usage in units. Keep in sync with Stripe products. */
export const PLANS = {
  free: {
    name: "Preview",
    priceCents: 0,
    aiGenerationsPerMonth: 25,
    monthlyWidgetImpressions: 0,
    maxNewsletters: 1,
    maxSeats: 2,
    description: "Build and preview popups. No live publishing or sending.",
  },
  starter: {
    name: "Starter",
    priceCents: 3900,
    trialDays: 14,
    aiGenerationsPerMonth: 300,
    monthlyWidgetImpressions: 100_000,
    maxNewsletters: 3,
    maxSeats: 5,
    description: "Live popups, signup pages, SMS newsletters, CRM sync and automations. SMS usage billed separately.",
  },
} as const;

export type PlanKey = keyof typeof PLANS;

/** Default messaging guardrails for new workspaces (adjustable by platform admins). */
export const DEFAULT_SENDING_LIMITS = {
  /** Max outbound marketing segments per rolling 24h. */
  dailySegmentLimit: 2_000,
  /** Max recipients in a single send. */
  maxRecipientsPerCampaign: 5_000,
  /** Messages per second submitted to the provider for this workspace. */
  sendRatePerSecond: 1,
  /** Auto-pause sending when opt-out rate in a campaign exceeds this (fraction). */
  optOutPauseThreshold: 0.05,
  /** Auto-pause when provider failures exceed this fraction (min 50 sends). */
  failurePauseThreshold: 0.25,
};
