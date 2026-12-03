import { z } from "zod";
import { db, json } from "@/lib/db";
import { env } from "@/lib/env";
import { AppError, notFound } from "@/lib/http/errors";
import { audit } from "@/lib/audit";
import { hmacSha256, randomToken, safeEqual } from "@/lib/crypto";
import { putSecret } from "@/lib/secrets";
import { normalizePhone, isSupportedSmsCountry } from "@/lib/audience/normalize";
import { MockSmsProvider } from "./mock";
import { TwilioProvider } from "./twilio";
import { getSender, providerForSender, registrationFromCampaign, senderTestOnly, type SenderRow } from "./sender";
import { createOutboundMessage } from "./send";
import type { SenderCheck } from "./provider";
import { withComplianceFooter } from "./compose";

/**
 * SMS sender setup.
 * - BYO Twilio (beta): the customer connects their own Twilio account and an
 *   A2P 10DLC-registered Messaging Service. We read registration status from
 *   Twilio; live sending additionally requires platform review.
 * - Mock sender: only in mock mode, for demos and local development.
 */

export const TwilioConnectInput = z.object({
  accountSid: z.string().regex(/^AC[0-9a-fA-F]{32}$/, "Account SID starts with AC followed by 32 characters."),
  authToken: z.string().min(16).max(128),
  apiKeySid: z.string().regex(/^SK[0-9a-fA-F]{32}$/).optional().or(z.literal("").transform(() => undefined)),
  messagingServiceSid: z.string().regex(/^MG[0-9a-fA-F]{32}$/, "Messaging Service SID starts with MG followed by 32 characters."),
  businessName: z.string().min(1).max(120),
});

export async function connectTwilio(params: { workspaceId: string; userId: string; input: z.infer<typeof TwilioConnectInput>; requestId?: string }) {
  const i = params.input;
  const creds = { accountSid: i.accountSid, authToken: i.authToken, apiKeySid: i.apiKeySid };
  const provider = new TwilioProvider(creds);
  const check = await provider.checkSender(i.messagingServiceSid).catch((err: unknown): SenderCheck => ({
    ok: false,
    phoneNumbers: [] as string[],
    campaignStatus: null,
    usecase: null,
    error: err instanceof Error ? err.message : "Could not reach Twilio",
  }));
  if (!check.ok) throw new AppError("unprocessable", check.error ?? "Twilio rejected these credentials.");
  const registration = registrationFromCampaign(check.campaignStatus, check.phoneNumbers.length > 0);
  const existing = await getSender(params.workspaceId);
  const [s] = await db()<{ id: string }[]>`
    insert into sms_senders (id, workspace_id, provider, mode, provider_account_reference, messaging_service_id, phone_number, business_name, use_case,
                             registration_status, sending_status, status_notes)
    values (${existing?.provider === "twilio" ? existing.id : crypto.randomUUID()}, ${params.workspaceId}, 'twilio', 'byo', ${i.accountSid}, ${i.messagingServiceSid},
            ${check.phoneNumbers[0] ?? null}, ${i.businessName}, ${check.usecase}, ${registration}, 'disabled',
            ${registration === "approved" ? "Registration verified in Twilio. Live sending will be enabled after a short platform review." : null})
    on conflict (id) do update set provider_account_reference = excluded.provider_account_reference, messaging_service_id = excluded.messaging_service_id,
      phone_number = excluded.phone_number, business_name = excluded.business_name, use_case = excluded.use_case,
      registration_status = excluded.registration_status, status_notes = excluded.status_notes
    returning id`;
  await putSecret(params.workspaceId, "sms_sender", s!.id, creds);
  await db()`update workspaces set sms_registration_status = ${registration} where id = ${params.workspaceId}`;
  await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: "sms_sender.connected", resourceType: "sms_sender", resourceId: s!.id, metadata: { registration, numbers: check.phoneNumbers.length }, requestId: params.requestId });
  return { senderId: s!.id, registration, check: { accountName: check.accountName, messagingServiceName: check.messagingServiceName, phoneNumbers: check.phoneNumbers, campaignStatus: check.campaignStatus } };
}

/** Mock sender (demo / local only). Never available when mock mode is off. */
export async function connectMockSender(params: { workspaceId: string; userId: string; businessName: string }) {
  if (!env().SIGNAL_MOCK_MODE) throw new AppError("forbidden", "The mock sender is only available in mock mode.");
  const existing = await db()<{ id: string }[]>`select id from sms_senders where workspace_id = ${params.workspaceId} and provider = 'mock'`;
  if (existing.length) return existing[0]!.id;
  const check = await new MockSmsProvider().checkSender();
  const [s] = await db()<{ id: string }[]>`
    insert into sms_senders (workspace_id, provider, mode, phone_number, business_name, use_case, registration_status, sending_status, status_notes, approved_at)
    values (${params.workspaceId}, 'mock', 'mock', ${`+1555${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`}, ${params.businessName}, ${check.usecase},
            'approved', 'enabled', 'Mock sender: messages are simulated and never delivered to real phones.', now())
    returning id`;
  await db()`update workspaces set sms_registration_status = 'approved' where id = ${params.workspaceId}`;
  await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: "sms_sender.mock_connected", resourceType: "sms_sender", resourceId: s!.id });
  return s!.id;
}

/** Re-read registration status from the provider. Never enables live sending by itself. */
export async function refreshSenderStatus(params: { workspaceId: string; userId?: string | null; senderId: string }) {
  const sender = await getSender(params.workspaceId, params.senderId);
  if (!sender) throw notFound("Sender");
  if (sender.provider === "mock") return sender;
  const provider = await providerForSender(sender).catch(() => null);
  if (!provider) {
    await db()`update sms_senders set registration_status = 'disconnected' where id = ${sender.id}`;
    return { ...sender, registration_status: "disconnected" as const };
  }
  const check = await provider.checkSender(sender.messaging_service_id);
  const registration: SenderRow["registration_status"] = check.ok ? registrationFromCampaign(check.campaignStatus, check.phoneNumbers.length > 0) : "disconnected";
  // A previously approved sender that is no longer verified is immediately disabled.
  const sending = registration === "approved" ? sender.sending_status : "disabled";
  await db()`update sms_senders set registration_status = ${registration}, sending_status = ${sending}, phone_number = coalesce(${check.phoneNumbers[0] ?? null}, phone_number) where id = ${sender.id}`;
  await db()`update workspaces set sms_registration_status = ${registration} where id = ${params.workspaceId}`;
  if (registration !== sender.registration_status) {
    await audit({ workspaceId: params.workspaceId, actorId: params.userId ?? null, actorType: params.userId ? "user" : "system", action: "sms_sender.status_changed", resourceType: "sms_sender", resourceId: sender.id, metadata: { from: sender.registration_status, to: registration } });
  }
  return { ...sender, registration_status: registration, sending_status: sending };
}

// ---------------------------------------------------------------------------
// Test recipients (team members' own phones)
// ---------------------------------------------------------------------------

interface TestRecipient {
  phone: string;
  addedBy: string;
  codeHash?: string | null;
  codeExpiresAt?: string | null;
  verifiedAt?: string | null;
}

async function testRecipients(workspaceId: string): Promise<TestRecipient[]> {
  const [ws] = await db()<{ settings: { testRecipients?: TestRecipient[] } }[]>`select settings from workspaces where id = ${workspaceId}`;
  return ws?.settings?.testRecipients ?? [];
}

async function saveTestRecipients(workspaceId: string, list: TestRecipient[]) {
  await db()`update workspaces set settings = settings || ${json({ testRecipients: list.slice(0, 10) })} where id = ${workspaceId}`;
}

export async function listTestRecipients(workspaceId: string) {
  return (await testRecipients(workspaceId)).map((r) => ({ phone: r.phone, verified: Boolean(r.verifiedAt) }));
}

/** Send a 6-digit code to a team member's phone. Returns the code only for the mock provider. */
export async function startTestRecipientVerification(params: { workspaceId: string; userId: string; phone: string }) {
  const p = normalizePhone(params.phone);
  if (!p || !isSupportedSmsCountry(p)) throw new AppError("validation_failed", "Enter a valid US mobile number.");
  const sender = await getSender(params.workspaceId);
  if (!sender || !senderTestOnly(sender)) throw new AppError("conflict", "Connect an SMS sender before adding test phones.");
  const code = String(Math.floor(100000 + Math.random() * 900000));
  const list = (await testRecipients(params.workspaceId)).filter((r) => r.phone !== p.e164);
  list.push({ phone: p.e164, addedBy: params.userId, codeHash: hmacSha256(env().SESSION_SECRET, `${params.workspaceId}:${p.e164}:${code}`), codeExpiresAt: new Date(Date.now() + 10 * 60_000).toISOString(), verifiedAt: null });
  await saveTestRecipients(params.workspaceId, list);
  const [ws] = await db()<{ name: string }[]>`select name from workspaces where id = ${params.workspaceId}`;
  await createOutboundMessage(db(), {
    workspaceId: params.workspaceId,
    subscriberId: null,
    senderId: sender.id,
    kind: "test",
    body: withComplianceFooter(`Your verification code is ${code}. It expires in 10 minutes.`, { senderName: ws?.name ?? "", includeOptOut: false }),
    idempotencyKey: `verify-test:${p.e164}:${randomToken(6)}`,
    testTo: p.e164,
  });
  return { mockCode: sender.provider === "mock" ? code : null };
}

export async function confirmTestRecipient(params: { workspaceId: string; userId: string; phone: string; code: string }) {
  const p = normalizePhone(params.phone);
  if (!p) throw new AppError("validation_failed", "Invalid phone number.");
  const list = await testRecipients(params.workspaceId);
  const r = list.find((x) => x.phone === p.e164);
  if (!r?.codeHash || !r.codeExpiresAt || new Date(r.codeExpiresAt).getTime() < Date.now()) throw new AppError("conflict", "That code has expired. Send a new one.");
  const expected = hmacSha256(env().SESSION_SECRET, `${params.workspaceId}:${p.e164}:${params.code.trim()}`);
  if (!safeEqual(expected, r.codeHash)) throw new AppError("validation_failed", "That code isn't right.");
  r.verifiedAt = new Date().toISOString();
  r.codeHash = null;
  await saveTestRecipients(params.workspaceId, list);
  await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: "sms.test_recipient_verified", resourceType: "workspace", resourceId: params.workspaceId });
}

export async function removeTestRecipient(workspaceId: string, phone: string) {
  const list = (await testRecipients(workspaceId)).filter((r) => r.phone !== phone);
  await saveTestRecipients(workspaceId, list);
}

/** Send a rendered campaign draft to verified team phones. */
export async function sendTestMessage(params: { workspaceId: string; userId: string; body: string; phones: string[] }) {
  const sender = await getSender(params.workspaceId);
  if (!sender || !senderTestOnly(sender)) throw new AppError("conflict", "Connect an SMS sender to send tests.");
  const verified = new Set((await testRecipients(params.workspaceId)).filter((r) => r.verifiedAt).map((r) => r.phone));
  const targets = params.phones.filter((p) => verified.has(p)).slice(0, 5);
  if (!targets.length) throw new AppError("conflict", "Add and verify a test phone first.");
  const ref = randomToken(6);
  for (const to of targets) {
    await createOutboundMessage(db(), { workspaceId: params.workspaceId, subscriberId: null, senderId: sender.id, kind: "test", body: `[TEST] ${params.body}`, idempotencyKey: `test:${ref}:${to}`, testTo: to });
  }
  await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: "sms.test_sent", resourceType: "workspace", resourceId: params.workspaceId, metadata: { count: targets.length } });
  return { sent: targets.length };
}
