import { createHash } from "node:crypto";
import { NeedsReviewError, type ConnectionInfo, type CrmContact, type CrmProvider, type UpsertResult } from "./types";

/**
 * Mock CRM for demos and tests (clearly labeled "Demo CRM" in the UI).
 * Deterministic: the same email always maps to the same record id.
 * An email containing "+crmfail" simulates a transient provider error.
 */
export class MockCrmProvider implements CrmProvider {
  readonly name = "mock_crm" as const;
  async testConnection(): Promise<ConnectionInfo> {
    return { ok: true, accountName: "Demo CRM (mock)", accountId: "mock" };
  }
  async ensureProperties() {}
  async upsertContact(c: CrmContact): Promise<UpsertResult> {
    if (!c.email) throw new NeedsReviewError("The demo CRM matches contacts by email; this subscriber has only a phone number.");
    if (c.email.includes("+crmfail")) throw new Error("Simulated transient CRM error");
    const id = `mock_${createHash("sha256").update(c.email).digest("hex").slice(0, 12)}`;
    return { externalId: id, created: false, url: null };
  }
}
