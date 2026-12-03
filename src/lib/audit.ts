import { db, json } from "@/lib/db";

export interface AuditEntry {
  workspaceId: string | null;
  actorId?: string | null;
  actorType?: "user" | "system" | "platform_admin" | "provider";
  action: string;
  resourceType: string;
  resourceId?: string | null;
  metadata?: Record<string, unknown>;
  requestId?: string;
}

/** Append-only audit log. Metadata must not contain message bodies or PII. */
export async function audit(entry: AuditEntry) {
  await db()`
    insert into audit_logs (workspace_id, actor_id, actor_type, action, resource_type, resource_id, metadata, request_id)
    values (${entry.workspaceId}, ${entry.actorId ?? null}, ${entry.actorType ?? "user"}, ${entry.action},
            ${entry.resourceType}, ${entry.resourceId ?? null}, ${json(entry.metadata ?? {})}, ${entry.requestId ?? null})`;
}
