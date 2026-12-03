/**
 * Re-encrypts every stored integration secret (Twilio, HubSpot, webhook signing
 * secrets) with the current APP_ENCRYPTION_KEY.
 *
 * Rotation procedure:
 *   1. Generate a new key: `openssl rand -base64 48`
 *   2. Move the current key into APP_ENCRYPTION_KEYS_PREVIOUS as "v<current>:<old key>"
 *      (comma-separate multiple older keys).
 *   3. Set APP_ENCRYPTION_KEY to the new key and increment APP_ENCRYPTION_KEY_VERSION.
 *   4. Deploy the new configuration to the app and worker, then run `pnpm secrets:rotate`.
 *   5. Once this reports success, remove the old key from APP_ENCRYPTION_KEYS_PREVIOUS.
 *
 * Prints counts only — never secret values.
 */
import "dotenv/config";

async function main() {
  const { rotateAllSecrets } = await import("@/lib/secrets");
  const { closeDb } = await import("@/lib/db");
  try {
    const n = await rotateAllSecrets();
    console.log(`re-encrypted ${n} secret(s) with key version ${process.env.APP_ENCRYPTION_KEY_VERSION ?? 1}`);
  } finally {
    await closeDb();
  }
}

main().catch((e) => {
  // Error messages from the crypto layer don't include key material or plaintext.
  console.error(e instanceof Error ? e.message : "rotation failed");
  process.exit(1);
});
