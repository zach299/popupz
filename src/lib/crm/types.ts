export type CrmProviderName = "hubspot" | "salesforce" | "pipedrive" | "attio" | "mock_crm";

/** Normalized contact payload sent to a CRM. Empty values are never sent (no blanking). */
export interface CrmContact {
  email: string | null;
  phone: string | null;
  firstName: string | null;
  lastName: string | null;
  company: string | null;
  jobTitle: string | null;
  website: string | null;
  /** Namespaced custom properties (e.g. signal_sms_status). */
  properties: Record<string, string | number | boolean>;
}

export interface UpsertResult {
  externalId: string;
  url?: string | null;
  created: boolean;
}

export interface ConnectionInfo {
  ok: boolean;
  accountName?: string;
  accountId?: string;
  message?: string;
}

export interface CrmProvider {
  readonly name: CrmProviderName;
  testConnection(): Promise<ConnectionInfo>;
  /** Create the namespaced custom properties if they don't exist. Idempotent. */
  ensureProperties(): Promise<void>;
  upsertContact(contact: CrmContact): Promise<UpsertResult>;
}

/** Contact needs a human decision (e.g. phone-only contact in an email-keyed CRM). */
export class NeedsReviewError extends Error {}
/** Credentials were rejected; the integration must be reconnected. */
export class CrmAuthError extends Error {}
/** Provider rate limited the request. */
export class CrmRateLimitError extends Error {
  constructor(
    message: string,
    readonly retryAfterSeconds: number,
  ) {
    super(message);
  }
}

export const CRM_CATALOG: { provider: CrmProviderName | "webhook"; name: string; status: "available" | "coming_soon"; description: string }[] = [
  { provider: "hubspot", name: "HubSpot", status: "available", description: "Create and update contacts with subscription status, source and engagement properties." },
  { provider: "webhook", name: "Webhooks", status: "available", description: "Send signed JSON events to any HTTPS endpoint (Zapier, Make, your own backend)." },
  { provider: "salesforce", name: "Salesforce", status: "coming_soon", description: "Sync subscribers to Leads or Contacts." },
  { provider: "pipedrive", name: "Pipedrive", status: "coming_soon", description: "Sync subscribers to People." },
  { provider: "attio", name: "Attio", status: "coming_soon", description: "Sync subscribers to People records." },
];
