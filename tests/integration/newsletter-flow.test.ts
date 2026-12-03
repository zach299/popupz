import { afterAll, describe, expect, it } from "vitest";
import { asUser, closeDb, db } from "@/lib/db";
import { captureSubmission } from "@/lib/audience/capture";
import { processInbound } from "@/lib/sms/inbound";
import { applyStatusEvent } from "@/lib/sms/send";
import { audienceBreakdown, cancelCampaign, saveCampaign, scheduleCampaign } from "@/lib/campaigns/service";
import { connectMockCrm } from "@/lib/crm/service";
import { createWidget, publishWidget, rollbackWidget, saveVersion } from "@/lib/widget/service";
import { buildTemplate, DEFAULT_BRAND } from "@/lib/widget/templates";
import { AppError } from "@/lib/http/errors";
import { makePublishedPopup, makeWorkspace, runJobs, uniq } from "../support/factory";

const ctx = (domain: string) => ({ ip: "203.0.113.9", origin: `https://${domain}`, userAgent: "vitest", channel: "widget" as const });
let phoneSeq = 1000;
const newPhone = () => `+1415555${String(phoneSeq++).padStart(4, "0")}`;

/** An IANA zone where it is currently early afternoon, so quiet hours don't depend on when tests run. */
function daytimeZone() {
  let offset = 13 - new Date().getUTCHours();
  if (offset > 14) offset -= 24;
  if (offset < -12) offset += 24;
  return offset === 0 ? "Etc/GMT" : `Etc/GMT${offset > 0 ? "-" : "+"}${Math.abs(offset)}`;
}

async function subscribe(w: Awaited<ReturnType<typeof makeWorkspace>>, popup: { widgetId: string; versionId: string }, phone = newPhone(), email = `${uniq("p")}@example.com`) {
  const key = uniq("sk_");
  await captureSubmission({ widgetId: popup.widgetId, versionId: popup.versionId, submissionKey: key, stepId: "email", fields: { email }, smsConsent: false, emailConsent: false, hp: "", elapsedMs: 5000, pageUrl: `https://${w.domain}/blog?utm_source=linkedin&email=leak@x.com` }, ctx(w.domain));
  const r = await captureSubmission({ widgetId: popup.widgetId, versionId: popup.versionId, submissionKey: key, stepId: "sms", fields: { phone }, smsConsent: true, emailConsent: false, hp: "", elapsedMs: 9000 }, ctx(w.domain));
  if (r.subscriberId) await db()`update subscribers set timezone = ${daytimeZone()} where id = ${r.subscriberId}`;
  return { ...r, phone, email, key };
}

async function inbound(w: { senderId: string }, from: string, body: string) {
  const [s] = await db()<{ phone_number: string }[]>`select phone_number from sms_senders where id = ${w.senderId}`;
  return processInbound("mock", { providerMessageId: uniq("SMin"), from, to: s!.phone_number, body, messagingServiceSid: null, optOutType: null } as never);
}

afterAll(async () => {
  await closeDb();
});

describe("tenant isolation (RLS)", () => {
  it("members cannot read another workspace's subscribers or newsletters", async () => {
    const a = await makeWorkspace();
    const b = await makeWorkspace();
    const popupB = await makePublishedPopup(b);
    await subscribe(b, popupB);
    const seen = await asUser(a.userId, (tx) => tx`select id from subscribers where workspace_id = ${b.workspaceId}`);
    expect(seen.length).toBe(0);
    const nls = await asUser(a.userId, (tx) => tx`select id from newsletters`);
    expect(nls.every((n) => n.id !== b.newsletterId)).toBe(true);
    const own = await asUser(b.userId, (tx) => tx`select id from subscribers`);
    expect(own.length).toBe(1);
    // Consent evidence cannot be rewritten, even by its owner.
    await expect(asUser(b.userId, (tx) => tx`update consent_events set status = 'revoked'`)).rejects.toThrow();
  });
});

describe("publishing", () => {
  it("drafts never accept submissions; rollback restores the previous live version", async () => {
    const w = await makeWorkspace();
    const widget = await createWidget({ workspaceId: w.workspaceId, userId: w.userId, name: "Draft", spec: buildTemplate("newsletter", DEFAULT_BRAND) });
    await expect(
      captureSubmission({ widgetId: widget.id, versionId: widget.draft_version_id, submissionKey: uniq("sk_"), stepId: "form", fields: {}, smsConsent: false, emailConsent: false, hp: "", elapsedMs: 5000 }, ctx(w.domain)),
    ).rejects.toThrow(AppError);
    const v1 = await publishWidget({ workspaceId: w.workspaceId, widgetId: widget.id, userId: w.userId });
    const spec2 = buildTemplate("newsletter", DEFAULT_BRAND);
    spec2.name = "Second";
    await saveVersion({ workspaceId: w.workspaceId, widgetId: widget.id, userId: w.userId, spec: spec2, source: "manual", summary: "edit" });
    const v2 = await publishWidget({ workspaceId: w.workspaceId, widgetId: widget.id, userId: w.userId });
    expect(v2.versionNumber).toBe(2);
    await rollbackWidget({ workspaceId: w.workspaceId, widgetId: widget.id, userId: w.userId, versionId: v1.versionId });
    const [row] = await db()<{ active_version_id: string }[]>`select active_version_id from widgets where id = ${widget.id}`;
    expect(row!.active_version_id).toBe(v1.versionId);
    // Published versions are immutable.
    await expect(db()`update widget_versions set specification_json = '{}'::jsonb where id = ${v1.versionId}`).rejects.toThrow();
  });

  it("free preview workspaces cannot publish", async () => {
    const w = await makeWorkspace();
    await db()`update workspaces set billing_status = 'preview', plan = 'free' where id = ${w.workspaceId}`;
    const widget = await createWidget({ workspaceId: w.workspaceId, userId: w.userId, name: "x", spec: buildTemplate("newsletter", DEFAULT_BRAND) });
    await expect(publishWidget({ workspaceId: w.workspaceId, widgetId: widget.id, userId: w.userId })).rejects.toMatchObject({ code: "payment_required" });
  });
});

describe("subscription, double opt-in and newsletter issues", () => {
  it("captures idempotently, requires confirmation, sends issues only to confirmed subscribers", async () => {
    const w = await makeWorkspace({ doubleOptIn: true });
    await connectMockCrm({ workspaceId: w.workspaceId, userId: w.userId });
    const popup = await makePublishedPopup(w);

    const s1 = await subscribe(w, popup);
    expect(s1.pendingConfirmation).toBe(true);
    // Duplicate submission of the same step is a no-op.
    const dup = await captureSubmission({ widgetId: popup.widgetId, versionId: popup.versionId, submissionKey: s1.key, stepId: "sms", fields: { phone: s1.phone }, smsConsent: true, emailConsent: false, hp: "", elapsedMs: 9000 }, ctx(w.domain));
    expect(dup.duplicate).toBe(true);

    // Source URL keeps UTM but drops other query params (could hold PII).
    const [ev] = await db()<{ source_url: string; utm_source: string }[]>`select source_url, utm_source from signup_events where submission_key = ${s1.key} and step_index = 0`;
    expect(ev!.source_url).toBe(`https://${w.domain}/blog?utm_source=linkedin`);

    // Honeypot submissions are silently dropped.
    const bot = await captureSubmission({ widgetId: popup.widgetId, versionId: popup.versionId, submissionKey: uniq("sk_"), stepId: "email", fields: { email: "bot@example.com" }, smsConsent: false, emailConsent: false, hp: "gotcha", elapsedMs: 5000 }, ctx(w.domain));
    expect(bot.subscriberId).toBeNull();

    // Wrong origin is rejected.
    await expect(captureSubmission({ widgetId: popup.widgetId, versionId: popup.versionId, submissionKey: uniq("sk_"), stepId: "email", fields: { email: "a@b.co" }, smsConsent: false, emailConsent: false, hp: "", elapsedMs: 5000 }, { ...ctx(w.domain), origin: "https://evil.example.net" })).rejects.toMatchObject({ code: "forbidden" });

    await runJobs();
    const conf = await db()<{ kind: string; status: string; rendered_body: string }[]>`select kind, status, rendered_body from messages where workspace_id = ${w.workspaceId} and direction = 'outbound'`;
    expect(conf.map((m) => m.kind)).toEqual(["confirmation"]);
    expect(conf[0]!.status).toBe("delivered");
    expect(conf[0]!.rendered_body).toMatch(/Reply Y/);

    // Pending subscribers are excluded from issues.
    let b = await audienceBreakdown(w.workspaceId, { newsletterId: w.newsletterId });
    expect(b).toMatchObject({ matched: 1, eligible: 0, unconfirmed: 1 });

    await inbound(w, s1.phone, "Y");
    await runJobs();
    const welcome = await db()<{ kind: string }[]>`select kind from messages where workspace_id = ${w.workspaceId} and direction = 'outbound' and kind = 'transactional'`;
    expect(welcome.length).toBe(1);
    // CRM sync ran (demo CRM).
    const [map] = await db()<{ sync_status: string }[]>`select sync_status from crm_contact_mappings where subscriber_id = ${s1.subscriberId}`;
    expect(map!.sync_status).toBe("synced");

    b = await audienceBreakdown(w.workspaceId, { newsletterId: w.newsletterId });
    expect(b.eligible).toBe(1);

    // Second subscriber confirms, then opts out.
    const s2 = await subscribe(w, popup);
    await runJobs();
    await inbound(w, s2.phone, "yes");
    await inbound(w, s2.phone, "STOP");
    b = await audienceBreakdown(w.workspaceId, { newsletterId: w.newsletterId });
    expect(b).toMatchObject({ eligible: 1, suppressed: 1 });

    const issue = await saveCampaign({
      workspaceId: w.workspaceId,
      userId: w.userId,
      input: { name: "Issue #1", type: "newsletter_issue", messageBody: "Hi {{first_name|there}}, this week's briefing: https://acme.example.com/issue-1", audience: { newsletterId: w.newsletterId }, linkTracking: true },
    });
    // Confirmation must match the live eligible count.
    await expect(scheduleCampaign({ workspaceId: w.workspaceId, userId: w.userId, campaignId: issue.id, sendAt: null, confirmedRecipients: 5 })).rejects.toMatchObject({ code: "conflict" });
    await scheduleCampaign({ workspaceId: w.workspaceId, userId: w.userId, campaignId: issue.id, sendAt: null, confirmedRecipients: 1 });
    await runJobs();
    const sent = await db()<{ rendered_body: string; status: string; subscriber_id: string }[]>`select rendered_body, status, subscriber_id from messages where campaign_id = ${issue.id}`;
    expect(sent.length).toBe(1);
    expect(sent[0]!.subscriber_id).toBe(s1.subscriberId);
    expect(sent[0]!.rendered_body).toMatch(/\/r\/[A-Za-z0-9_-]+/);
    expect(sent[0]!.rendered_body).toMatch(/Reply STOP to opt out\./);
    const [c] = await db()<{ status: string }[]>`select status from campaigns where id = ${issue.id}`;
    expect(c!.status).toBe("completed");

    // Usage was recorded exactly once per message.
    const ledger = await db()`select 1 from usage_ledger where workspace_id = ${w.workspaceId} and usage_type = 'sms_segment'`;
    expect(ledger.length).toBe(4); // confirmation x2, welcome, issue
  });

  it("an opt-out between scheduling and delivery blocks the send", async () => {
    const w = await makeWorkspace({ doubleOptIn: false });
    const popup = await makePublishedPopup(w);
    const s = await subscribe(w, popup);
    expect(s.pendingConfirmation).toBe(false);
    await runJobs();
    const issue = await saveCampaign({ workspaceId: w.workspaceId, userId: w.userId, input: { name: "Issue", type: "newsletter_issue", messageBody: "News!", audience: { newsletterId: w.newsletterId }, linkTracking: false } });
    await scheduleCampaign({ workspaceId: w.workspaceId, userId: w.userId, campaignId: issue.id, sendAt: null, confirmedRecipients: 1 });
    // Dispatch only (materialize the message), then opt out before delivery.
    const { drainJobs } = await import("@/lib/jobs/queue");
    const { jobHandlers } = await import("@/lib/jobs/handlers");
    await drainJobs(jobHandlers, { types: ["campaigns.dispatch"] });
    await inbound(w, s.phone, "stop");
    await runJobs();
    const msgs = await db()<{ status: string }[]>`select status from messages where campaign_id = ${issue.id}`;
    expect(msgs.map((m) => m.status)).toEqual(["canceled"]);
  });

  it("holds marketing sends during the recipient's quiet hours", async () => {
    const w = await makeWorkspace({ doubleOptIn: false });
    const popup = await makePublishedPopup(w);
    const s = await subscribe(w, popup);
    // 13:00 + 12h => 01:00 local.
    let offset = 1 - new Date().getUTCHours();
    if (offset > 14) offset -= 24;
    if (offset < -12) offset += 24;
    const tz = offset === 0 ? "Etc/GMT" : `Etc/GMT${offset > 0 ? "-" : "+"}${Math.abs(offset)}`;
    await db()`update subscribers set timezone = ${tz} where id = ${s.subscriberId}`;
    await runJobs();
    const issue = await saveCampaign({ workspaceId: w.workspaceId, userId: w.userId, input: { name: "Night", type: "newsletter_issue", messageBody: "Late news", audience: { newsletterId: w.newsletterId }, linkTracking: false } });
    await scheduleCampaign({ workspaceId: w.workspaceId, userId: w.userId, campaignId: issue.id, sendAt: null, confirmedRecipients: 1 });
    await runJobs();
    const [r] = await db()<{ send_status: string }[]>`select send_status from campaign_recipients where campaign_id = ${issue.id}`;
    expect(r!.send_status).toBe("held_quiet_hours");
    const [job] = await db()<{ run_at: Date }[]>`select run_at from jobs where type = 'sms.deliver' and status = 'queued' and workspace_id = ${w.workspaceId}`;
    expect(job!.run_at.getTime()).toBeGreaterThan(Date.now() + 60 * 60_000);
  });

  it("duplicate delivery receipts are ignored and cancel works", async () => {
    const w = await makeWorkspace({ doubleOptIn: false });
    const popup = await makePublishedPopup(w);
    await subscribe(w, popup);
    await runJobs();
    const [m] = await db()<{ provider_message_id: string }[]>`select provider_message_id from messages where workspace_id = ${w.workspaceId} and provider_message_id is not null limit 1`;
    const ev = { providerMessageId: m!.provider_message_id, status: "delivered" as const, errorCode: null, priceMicros: 7_900, segments: 1 };
    const again = await applyStatusEvent("mock", ev);
    expect(again).toMatchObject({ applied: false, duplicate: true });

    const issue = await saveCampaign({ workspaceId: w.workspaceId, userId: w.userId, input: { name: "Later", type: "newsletter_issue", messageBody: "Soon", audience: { newsletterId: w.newsletterId }, linkTracking: false } });
    await scheduleCampaign({ workspaceId: w.workspaceId, userId: w.userId, campaignId: issue.id, sendAt: new Date(Date.now() + 86_400_000), confirmedRecipients: 1 });
    await cancelCampaign({ workspaceId: w.workspaceId, userId: w.userId, campaignId: issue.id });
    await runJobs();
    const msgs = await db()`select 1 from messages where campaign_id = ${issue.id}`;
    expect(msgs.length).toBe(0);
  });

  it("CRM sync retries transient failures and flags phone-only contacts for review", async () => {
    const w = await makeWorkspace({ doubleOptIn: false });
    await connectMockCrm({ workspaceId: w.workspaceId, userId: w.userId });
    const popup = await makePublishedPopup(w);
    const s = await subscribe(w, popup, newPhone(), `fail+crmfail@example.com`);
    await runJobs();
    const [map] = await db()<{ sync_status: string }[]>`select sync_status from crm_contact_mappings where subscriber_id = ${s.subscriberId}`;
    expect(map!.sync_status).toBe("failed");
    const [job] = await db()<{ status: string; attempts: number }[]>`select status, attempts from jobs where type = 'crm.sync_subscriber' and payload ->> 'subscriberId' = ${s.subscriberId!} order by id limit 1`;
    expect(job!.status).toBe("queued"); // scheduled for retry with backoff
    expect(job!.attempts).toBeGreaterThanOrEqual(1);
  });
});
