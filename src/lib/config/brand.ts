/**
 * Centralized product branding. Rename the product by editing this file
 * (and NEXT_PUBLIC_PRODUCT_NAME if you want an environment override).
 */
export const brand = {
  name: process.env.NEXT_PUBLIC_PRODUCT_NAME ?? "Signal",
  tagline: "Build an audience you can actually reach.",
  description:
    "Create AI-powered website popups, grow your SMS subscriber list and reach your audience directly. Built for B2B marketing teams.",
  supportEmail: process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? "support@example.com",
  /** Prefix for namespaced CRM custom properties, e.g. signal_sms_status. */
  crmPropertyPrefix: process.env.CRM_PROPERTY_PREFIX ?? "signal",
  /** Global JS object exposed by the website SDK. */
  sdkGlobal: "Signal",
} as const;
