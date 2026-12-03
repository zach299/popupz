/**
 * Centralized product branding. Rename the product by editing this file
 * (and NEXT_PUBLIC_PRODUCT_NAME if you want an environment override).
 */
export const brand = {
  name: process.env.NEXT_PUBLIC_PRODUCT_NAME ?? "Signal",
  tagline: "The SMS newsletter for B2B.",
  description:
    "Grow an SMS newsletter your buyers actually read. AI-built signup popups and pages, consent you can prove, and short issues that land in the one inbox people check.",
  supportEmail: process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? "support@example.com",
  /** Prefix for namespaced CRM custom properties, e.g. signal_sms_status. */
  crmPropertyPrefix: process.env.CRM_PROPERTY_PREFIX ?? "signal",
  /** Global JS object exposed by the website SDK. */
  sdkGlobal: "Signal",
} as const;
