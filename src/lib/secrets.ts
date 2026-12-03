import { db } from "@/lib/db";
import { decryptSecret, encryptSecret } from "@/lib/crypto";

type OwnerType = "integration" | "sms_sender" | "webhook_endpoint";

/** Store a JSON secret encrypted at rest. Never returned to the browser. */
export async function putSecret(workspaceId: string, ownerType: OwnerType, ownerId: string, value: Record<string, unknown>) {
  const { ciphertext, keyVersion } = encryptSecret(JSON.stringify(value));
  await db()`
    insert into app_secrets (workspace_id, owner_type, owner_id, ciphertext, key_version)
    values (${workspaceId}, ${ownerType}, ${ownerId}, ${ciphertext}, ${keyVersion})
    on conflict (owner_type, owner_id) do update set ciphertext = excluded.ciphertext, key_version = excluded.key_version, rotated_at = now()`;
}

export async function getSecret<T = Record<string, unknown>>(workspaceId: string, ownerType: OwnerType, ownerId: string): Promise<T | null> {
  const [row] = await db()<{ ciphertext: string }[]>`
    select ciphertext from app_secrets where workspace_id = ${workspaceId} and owner_type = ${ownerType} and owner_id = ${ownerId}`;
  if (!row) return null;
  return JSON.parse(decryptSecret(row.ciphertext)) as T;
}

export async function deleteSecret(workspaceId: string, ownerType: OwnerType, ownerId: string) {
  await db()`delete from app_secrets where workspace_id = ${workspaceId} and owner_type = ${ownerType} and owner_id = ${ownerId}`;
}

/** Re-encrypt every secret with the current key version (run after rotating APP_ENCRYPTION_KEY). */
export async function rotateAllSecrets() {
  const rows = await db()<{ id: string; ciphertext: string }[]>`select id, ciphertext from app_secrets`;
  let n = 0;
  for (const r of rows) {
    const { ciphertext, keyVersion } = encryptSecret(decryptSecret(r.ciphertext));
    await db()`update app_secrets set ciphertext = ${ciphertext}, key_version = ${keyVersion}, rotated_at = now() where id = ${r.id}`;
    n++;
  }
  return n;
}
