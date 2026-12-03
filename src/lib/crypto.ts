import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";

/**
 * Secret encryption: AES-256-GCM with versioned keys.
 * Ciphertext format: v{version}:{iv b64url}:{tag b64url}:{data b64url}
 * Rotation: set APP_ENCRYPTION_KEY to the new key, move the previous one into
 * APP_ENCRYPTION_KEYS_PREVIOUS as "v1:<old>", bump APP_ENCRYPTION_KEY_VERSION,
 * then run `pnpm secrets:rotate` to re-encrypt.
 */

function deriveKey(material: string) {
  return createHash("sha256").update(material).digest();
}

function currentVersion() {
  return Number(process.env.APP_ENCRYPTION_KEY_VERSION ?? 1);
}

function keyFor(version: number): Buffer {
  if (version === currentVersion()) return deriveKey(env().APP_ENCRYPTION_KEY);
  const prev = env().APP_ENCRYPTION_KEYS_PREVIOUS ?? "";
  for (const entry of prev.split(",")) {
    const [v, ...rest] = entry.trim().split(":");
    if (v === `v${version}` && rest.length) return deriveKey(rest.join(":"));
  }
  throw new Error(`encryption key version ${version} not available`);
}

export function encryptSecret(plaintext: string): { ciphertext: string; keyVersion: number } {
  const version = currentVersion();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFor(version), iv);
  const data = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    ciphertext: `v${version}:${iv.toString("base64url")}:${tag.toString("base64url")}:${data.toString("base64url")}`,
    keyVersion: version,
  };
}

export function decryptSecret(ciphertext: string): string {
  const [v, iv, tag, data] = ciphertext.split(":");
  if (!v?.startsWith("v") || !iv || !tag || !data) throw new Error("malformed ciphertext");
  const decipher = createDecipheriv("aes-256-gcm", keyFor(Number(v.slice(1))), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

export function randomToken(bytes = 24) {
  return randomBytes(bytes).toString("base64url");
}

export function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function hmacSha256(secret: string, value: string, encoding: "hex" | "base64" = "hex") {
  return createHmac("sha256", secret).update(value).digest(encoding);
}

export function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/**
 * Stable hash of a normalized identifier (E.164 phone or lowercased email)
 * used for consent evidence and suppression. It is scoped per workspace so
 * hashes cannot be joined across tenants, and survives subscriber erasure.
 */
export function identifierHash(workspaceId: string, channel: "sms" | "email", normalized: string) {
  return sha256(`${workspaceId}:${channel}:${normalized}`);
}
