import { brand } from "@/lib/config/brand";
import { CrmAuthError, CrmRateLimitError, NeedsReviewError, type ConnectionInfo, type CrmContact, type CrmProvider, type UpsertResult } from "./types";

/**
 * HubSpot adapter (CRM v3 API) authenticated with a private app access token.
 *
 * Required private-app scopes: crm.objects.contacts.read,
 * crm.objects.contacts.write, crm.schemas.contacts.read,
 * crm.schemas.contacts.write.
 *
 * Contacts are upserted by email via POST /crm/v3/objects/contacts/batch/upsert
 * with idProperty=email. HubSpot keys contacts by email, so phone-only
 * subscribers are marked "needs review" instead of creating duplicates.
 */

const API = "https://api.hubapi.com";
const prefix = brand.crmPropertyPrefix;

export const HUBSPOT_PROPERTIES: { name: string; label: string; type: "string" | "enumeration" | "datetime" | "number"; fieldType: string; options?: string[] }[] = [
  { name: `${prefix}_sms_status`, label: `${brand.name} SMS status`, type: "enumeration", fieldType: "select", options: ["none", "pending", "subscribed", "unsubscribed"] },
  { name: `${prefix}_newsletters`, label: `${brand.name} newsletters`, type: "string", fieldType: "text" },
  { name: `${prefix}_signup_source`, label: `${brand.name} signup source`, type: "string", fieldType: "text" },
  { name: `${prefix}_first_popup`, label: `${brand.name} first popup`, type: "string", fieldType: "text" },
  { name: `${prefix}_utm_source`, label: `${brand.name} first UTM source`, type: "string", fieldType: "text" },
  { name: `${prefix}_utm_campaign`, label: `${brand.name} first UTM campaign`, type: "string", fieldType: "text" },
  { name: `${prefix}_sms_consent_at`, label: `${brand.name} SMS consent date`, type: "datetime", fieldType: "date" },
  { name: `${prefix}_last_clicked_at`, label: `${brand.name} last SMS link click`, type: "datetime", fieldType: "date" },
];

export class HubSpotProvider implements CrmProvider {
  readonly name = "hubspot" as const;
  constructor(
    private readonly token: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await this.fetchImpl(`${API}${path}`, {
      method,
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json", accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 401 || res.status === 403) throw new CrmAuthError(`HubSpot rejected the access token (HTTP ${res.status}). Check the private app token and scopes.`);
    if (res.status === 429) throw new CrmRateLimitError("HubSpot rate limit", Number(res.headers.get("retry-after")) || 10);
    const text = await res.text();
    const data = text ? (JSON.parse(text) as T & { message?: string }) : ({} as T & { message?: string });
    if (!res.ok) throw new Error(`HubSpot ${method} ${path.split("?")[0]} failed (HTTP ${res.status}): ${(data.message ?? "").slice(0, 200)}`);
    return data;
  }

  async testConnection(): Promise<ConnectionInfo> {
    const info = await this.call<{ portalId: number; uiDomain?: string; companyName?: string }>("GET", "/account-info/v3/details");
    await this.call("GET", "/crm/v3/objects/contacts?limit=1&properties=email");
    return { ok: true, accountId: String(info.portalId), accountName: info.companyName ?? `HubSpot portal ${info.portalId}` };
  }

  async ensureProperties(): Promise<void> {
    const group = `${prefix}_properties`;
    const groups = await this.call<{ results: { name: string }[] }>("GET", "/crm/v3/properties/contacts/groups");
    if (!groups.results.some((g) => g.name === group)) {
      await this.call("POST", "/crm/v3/properties/contacts/groups", { name: group, label: brand.name, displayOrder: -1 });
    }
    const existing = await this.call<{ results: { name: string }[] }>("GET", "/crm/v3/properties/contacts");
    const have = new Set(existing.results.map((p) => p.name));
    for (const p of HUBSPOT_PROPERTIES) {
      if (have.has(p.name)) continue;
      await this.call("POST", "/crm/v3/properties/contacts", {
        name: p.name,
        label: p.label,
        type: p.type,
        fieldType: p.fieldType,
        groupName: group,
        options: p.options?.map((o, i) => ({ label: o[0]!.toUpperCase() + o.slice(1), value: o, displayOrder: i })),
      });
    }
  }

  async upsertContact(c: CrmContact): Promise<UpsertResult> {
    if (!c.email) throw new NeedsReviewError("HubSpot contacts are matched by email; this subscriber has only a phone number.");
    const properties: Record<string, string> = {};
    const put = (k: string, v: string | number | boolean | null | undefined) => {
      if (v === null || v === undefined || v === "") return; // never blank existing CRM values
      properties[k] = String(v);
    };
    put("email", c.email);
    put("firstname", c.firstName);
    put("lastname", c.lastName);
    put("company", c.company);
    put("jobtitle", c.jobTitle);
    put("website", c.website);
    put("mobilephone", c.phone);
    for (const [k, v] of Object.entries(c.properties)) put(k, v);
    const res = await this.call<{ results: { id: string; new?: boolean }[] }>("POST", "/crm/v3/objects/contacts/batch/upsert", {
      inputs: [{ idProperty: "email", id: c.email, properties }],
    });
    const r = res.results[0];
    if (!r) throw new Error("HubSpot upsert returned no result");
    return { externalId: r.id, created: Boolean(r.new), url: null };
  }
}

export function hubspotRecordUrl(portalId: string | undefined, contactId: string) {
  return portalId ? `https://app.hubspot.com/contacts/${portalId}/record/0-1/${contactId}` : null;
}
