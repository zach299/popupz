import { z } from "zod";
import { db, json, type Tx } from "@/lib/db";
import { AppError } from "@/lib/http/errors";
import { enqueue } from "@/lib/jobs/queue";
import { sha256 } from "@/lib/crypto";
import { walkNodes, type WidgetSpec, type WidgetStep } from "@/lib/widget/schema";
import { isSupportedSmsCountry, normalizeEmail, normalizePhone } from "./normalize";
import { enqueueSubscriberSync, isSmsSuppressed, recordConsentEvent, refreshSmsRollup } from "@/lib/consent/service";

export const SubmissionSchema = z.object({
  widgetId: z.string().uuid(),
  versionId: z.string().uuid(),
  /** Client-generated id shared by all steps of one widget display. */
  submissionKey: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  stepId: z.string().max(40),
  fields: z.record(z.string().max(60), z.string().max(500)).default({}),
  smsConsent: z.boolean().default(false),
  emailConsent: z.boolean().default(false),
  hp: z.string().max(200).default(""),
  elapsedMs: z.number().int().min(0).max(86_400_000).default(0),
  pageUrl: z.string().max(2048).optional(),
  referrer: z.string().max(2048).optional(),
  turnstileToken: z.string().max(4096).optional(),
});
export type Submission = z.infer<typeof SubmissionSchema>;

export interface SubmissionContext {
  ip: string;
  origin: string | null;
  userAgent: string | null;
  /** "widget" via the website SDK, "signup_page" via hosted pages. */
  channel: "widget" | "signup_page";
}

const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;

/** Keep origin + path + UTM parameters only; drop everything else (may contain PII). */
export function sanitizeSourceUrl(input: string | undefined | null) {
  if (!input) return { url: null as string | null, utm: {} as Record<string, string> };
  try {
    const u = new URL(input);
    if (u.protocol !== "https:" && u.protocol !== "http:") return { url: null, utm: {} };
    const utm: Record<string, string> = {};
    const kept = new URLSearchParams();
    for (const k of UTM_KEYS) {
      const v = u.searchParams.get(k);
      if (v) {
        utm[k] = v.slice(0, 200);
        kept.set(k, v.slice(0, 200));
      }
    }
    const q = kept.toString();
    return { url: `${u.origin}${u.pathname}${q ? `?${q}` : ""}`.slice(0, 1000), utm };
  } catch {
    return { url: null, utm: {} };
  }
}

export function sanitizeReferrer(input: string | undefined | null) {
  if (!input) return null;
  try {
    const u = new URL(input);
    return `${u.origin}${u.pathname}`.slice(0, 500);
  } catch {
    return null;
  }
}

function hostMatches(host: string, domain: string, allowSubdomains: boolean) {
  const h = host.toLowerCase().replace(/^www\./, "");
  const d = domain.toLowerCase();
  return h === d || (allowSubdomains && h.endsWith(`.${d}`));
}

interface PublishedWidget {
  id: string;
  workspace_id: string;
  kind: "popup" | "signup_page";
  status: string;
  newsletter_id: string | null;
  site_domain: string | null;
  site_allow_subdomains: boolean | null;
  site_verified: string | null;
  spec: WidgetSpec;
  version_published_at: Date | null;
  signup_page_id: string | null;
  workspace_paused: boolean;
}

type CaptureResult = { ok: true; subscriberId: string | null; pendingConfirmation: boolean; duplicate: boolean };

/**
 * Accept a widget/signup-page submission. Idempotent per (submissionKey, step).
 * CRM/webhook/automation work is enqueued, never performed synchronously.
 */
export async function captureSubmission(input: Submission, ctx: SubmissionContext): Promise<CaptureResult> {
  const [w] = await db()<PublishedWidget[]>`
    select w.id, w.workspace_id, w.kind, w.status, w.newsletter_id,
           s.domain as site_domain, s.allow_subdomains as site_allow_subdomains, s.verification_status as site_verified,
           v.specification_json as spec, v.published_at as version_published_at,
           sp.id as signup_page_id, ws.sending_paused as workspace_paused
    from widgets w
    join widget_versions v on v.id = ${input.versionId} and v.widget_id = w.id
    join workspaces ws on ws.id = w.workspace_id
    left join sites s on s.id = w.site_id
    left join signup_pages sp on sp.widget_id = w.id
    where w.id = ${input.widgetId}`;
  // Drafts never accept submissions: the version must have been published,
  // and the widget must currently be live.
  if (!w || !w.version_published_at || w.status !== "published") throw new AppError("not_found", "This form is not available.");

  if (ctx.channel === "widget") {
    if (w.kind !== "popup") throw new AppError("not_found", "This form is not available.");
    if (ctx.origin && w.site_domain) {
      let host = "";
      try {
        host = new URL(ctx.origin).hostname;
      } catch {
        /* invalid */
      }
      // Abuse mitigation (not the only control): browsers send Origin; it must match the registered site.
      if (!host || !(hostMatches(host, w.site_domain, w.site_allow_subdomains ?? true) || host === "localhost" && process.env.NODE_ENV !== "production")) {
        throw new AppError("forbidden", "This form cannot be submitted from this website.");
      }
    }
  } else if (w.kind !== "signup_page") {
    throw new AppError("not_found", "This form is not available.");
  }

  // Bots: honeypot or inhumanly fast. Pretend success, store nothing.
  if (input.hp.trim() || input.elapsedMs < 800) {
    return { ok: true, subscriberId: null, pendingConfirmation: false, duplicate: false };
  }

  const spec = w.spec;
  const step = spec.steps.find((s) => s.id === input.stepId && s.kind === "form");
  if (!step) throw new AppError("bad_request", "Unknown form step.");
  const stepIndex = spec.steps.filter((s) => s.kind === "form").indexOf(step);

  // Accept only fields that this step actually renders.
  const allowed = new Map<string, { required: boolean }>();
  let stepHasSmsCheckbox = false;
  let stepHasEmailCheckbox = false;
  walkNodes(step.children, (n) => {
    if ((n.type === "input" || n.type === "select") && n.field) allowed.set(n.field.key, { required: n.field.required ?? (n.field.key === "email" || n.field.key === "phone") });
    if (n.type === "checkbox" && n.consent === "sms") stepHasSmsCheckbox = true;
    if (n.type === "checkbox" && n.consent === "email") stepHasEmailCheckbox = true;
  });
  const fields: Record<string, string> = {};
  for (const [k, v] of Object.entries(input.fields)) {
    const val = v.trim();
    if (allowed.has(k) && val) fields[k] = val.slice(0, k.startsWith("custom_") ? 500 : 254);
  }
  const fieldErrors: Record<string, string> = {};
  for (const [k, meta] of allowed) if (meta.required && !fields[k]) fieldErrors[k] = "This field is required.";

  const email = fields.email !== undefined ? normalizeEmail(fields.email) : null;
  if (fields.email !== undefined && !email) fieldErrors.email = "Enter a valid email address.";
  const phone = fields.phone !== undefined ? normalizePhone(fields.phone) : null;
  if (fields.phone !== undefined && !phone) fieldErrors.phone = "Enter a valid mobile number.";
  const smsConsent = Boolean(input.smsConsent && stepHasSmsCheckbox && phone);
  if (smsConsent && phone && !isSupportedSmsCountry(phone)) fieldErrors.phone = "We can only send texts to US mobile numbers right now.";
  if (phone && stepHasSmsCheckbox && !input.smsConsent) fieldErrors.__sms_consent = "Check the box to subscribe by text.";
  if (Object.keys(fieldErrors).length) throw new AppError("validation_failed", "Please check the highlighted fields.", { fieldErrors });

  const source = sanitizeSourceUrl(input.pageUrl);
  const referrer = sanitizeReferrer(input.referrer);
  const workspaceId = w.workspace_id;

  return db().begin(async (tx): Promise<CaptureResult> => {
    // Idempotency: one signup event per (submissionKey, step).
    const [existing] = await tx<{ subscriber_id: string | null }[]>`
      select subscriber_id from signup_events where workspace_id = ${workspaceId} and submission_key = ${input.submissionKey} and step_index = ${stepIndex}`;
    if (existing) return { ok: true, subscriberId: existing.subscriber_id, pendingConfirmation: false, duplicate: true };

    const subscriber = await resolveSubscriber(tx, workspaceId, input.submissionKey, email, phone?.e164 ?? null);
    const isNew = !subscriber;
    const newsletter = w.newsletter_id
      ? (await tx<{ id: string; double_opt_in: boolean; slug: string; name: string }[]>`select id, double_opt_in, slug, name from newsletters where id = ${w.newsletter_id}`)[0]
      : (await tx<{ id: string; double_opt_in: boolean; slug: string; name: string }[]>`select id, double_opt_in, slug, name from newsletters where workspace_id = ${workspaceId} order by is_default desc limit 1`)[0];

    const profile = {
      first_name: fields.first_name ?? null,
      last_name: fields.last_name ?? null,
      company: fields.company ?? null,
      job_title: fields.job_title ?? null,
      website: fields.website ?? null,
      country: fields.country ?? null,
    };
    const custom = Object.fromEntries(Object.entries(fields).filter(([k]) => k.startsWith("custom_")));
    const emailSubscribe = Boolean(email) && (input.emailConsent || !spec.consent.requireEmailCheckbox || !stepHasEmailCheckbox);

    let subscriberId: string;
    if (subscriber) {
      subscriberId = subscriber.id;
      // Never blank existing values; never attach an identifier owned by another contact.
      await tx`
        update subscribers set
          email = coalesce(${email && !subscriber.email_conflict ? email : null}, email),
          normalized_email = coalesce(normalized_email, ${email && !subscriber.email_conflict ? email : null}),
          phone = coalesce(phone, ${phone && !subscriber.phone_conflict ? fields.phone : null}),
          normalized_phone = coalesce(normalized_phone, ${phone && !subscriber.phone_conflict ? phone.e164 : null}),
          phone_country = coalesce(phone_country, ${phone?.country ?? null}),
          first_name = coalesce(${profile.first_name}, first_name),
          last_name = coalesce(${profile.last_name}, last_name),
          company = coalesce(${profile.company}, company),
          job_title = coalesce(${profile.job_title}, job_title),
          website = coalesce(${profile.website}, website),
          country = coalesce(${profile.country}, country),
          custom_fields = custom_fields || ${json(custom)},
          email_subscription_status = case
            when ${emailSubscribe} and email_subscription_status = 'none' then 'subscribed'
            when ${emailSubscribe && input.emailConsent} and email_subscription_status = 'unsubscribed' then 'subscribed'
            else email_subscription_status end,
          deleted_at = null
        where id = ${subscriberId}`;
    } else {
      const [created] = await tx<{ id: string }[]>`
        insert into subscribers (workspace_id, email, normalized_email, phone, normalized_phone, phone_country,
                                 first_name, last_name, company, job_title, website, country, custom_fields,
                                 email_subscription_status, source, first_widget_id, first_utm_source, first_utm_campaign)
        values (${workspaceId}, ${email}, ${email}, ${phone ? fields.phone! : null}, ${phone?.e164 ?? null}, ${phone?.country ?? null},
                ${profile.first_name}, ${profile.last_name}, ${profile.company}, ${profile.job_title}, ${profile.website}, ${profile.country},
                ${json(custom)}, ${emailSubscribe ? "subscribed" : "none"}, ${ctx.channel === "signup_page" ? "signup_page" : "widget"},
                ${w.id}, ${source.utm.utm_source ?? null}, ${source.utm.utm_campaign ?? null})
        returning id`;
      subscriberId = created!.id;
    }

    const evidenceBase = {
      submissionKey: input.submissionKey,
      pageUrl: source.url,
      privacyUrl: spec.consent.privacyUrl ?? null,
      termsUrl: spec.consent.termsUrl ?? null,
      ipHash: sha256(`${workspaceId}:${ctx.ip}`).slice(0, 32),
      userAgentFamily: (ctx.userAgent ?? "").split(/[\s/]/)[0]?.slice(0, 40) ?? null,
      channel: ctx.channel,
    };

    if (email && emailSubscribe) {
      await recordConsentEvent(tx, {
        workspaceId,
        subscriberId,
        channel: "email",
        status: "granted",
        method: ctx.channel === "signup_page" ? "signup_page" : "web_form",
        identifier: email,
        widgetId: w.id,
        widgetVersionId: input.versionId,
        signupPageId: w.signup_page_id,
        evidence: { ...evidenceBase, checkboxLabel: stepHasEmailCheckbox ? (spec.consent.emailCheckboxLabel ?? null) : null, explicitCheckbox: input.emailConsent },
      });
    }

    let pendingConfirmation = false;
    // SMS consent belongs to whichever contact owns the phone number.
    const smsSubscriberId = subscriber?.phone_owner_id ?? subscriberId;
    if (smsConsent && phone && newsletter) {
      const suppressed = await isSmsSuppressed(tx, workspaceId, phone.e164);
      const needsConfirmation = newsletter.double_opt_in || suppressed;
      const consentId = await recordConsentEvent(tx, {
        workspaceId,
        subscriberId: smsSubscriberId,
        channel: "sms",
        program: newsletter.slug,
        status: needsConfirmation ? "pending_confirmation" : "granted",
        method: ctx.channel === "signup_page" ? "signup_page" : "web_form",
        identifier: phone.e164,
        widgetId: w.id,
        widgetVersionId: input.versionId,
        signupPageId: w.signup_page_id,
        evidence: {
          ...evidenceBase,
          disclosureText: spec.consent.smsDisclosure,
          checkboxLabel: spec.consent.smsCheckboxLabel,
          checkboxDefaultUnchecked: true,
          newsletterId: newsletter.id,
          newsletterName: newsletter.name,
          doubleOptIn: newsletter.double_opt_in,
          previouslySuppressed: suppressed,
        },
      });
      const [ns] = await tx<{ status: string }[]>`
        select status from newsletter_subscriptions where newsletter_id = ${newsletter.id} and subscriber_id = ${smsSubscriberId}`;
      if (ns?.status !== "subscribed") {
        await tx`
          insert into newsletter_subscriptions (workspace_id, newsletter_id, subscriber_id, status, consented_at, confirmed_at, source_widget_id)
          values (${workspaceId}, ${newsletter.id}, ${smsSubscriberId}, ${needsConfirmation ? "pending" : "subscribed"}, now(),
                  ${needsConfirmation ? null : new Date()}, ${w.id})
          on conflict (newsletter_id, subscriber_id) do update set
            status = excluded.status, consented_at = now(), confirmed_at = excluded.confirmed_at, unsubscribed_at = null,
            source_widget_id = excluded.source_widget_id`;
        await tx`update subscribers set sms_consent_at = now() where id = ${smsSubscriberId}`;
        await refreshSmsRollup(tx, smsSubscriberId);
        if (needsConfirmation) {
          pendingConfirmation = true;
          await enqueue(
            "sms.send_confirmation",
            { workspaceId, subscriberId: smsSubscriberId, newsletterId: newsletter.id, consentEventId: consentId },
            { workspaceId, idempotencyKey: `confirm:${consentId}`, maxAttempts: 30 },
            tx,
          );
        } else {
          await enqueue(
            "automations.trigger",
            { workspaceId, event: "sms_confirmed", subscriberId: smsSubscriberId, newsletterId: newsletter.id, reference: consentId },
            { workspaceId, idempotencyKey: `auto:confirmed:${consentId}:${newsletter.id}` },
            tx,
          );
        }
      }
    }

    await tx`
      insert into signup_events (workspace_id, subscriber_id, widget_id, widget_version_id, signup_page_id, submission_key, step_index,
                                 is_new_subscriber, email_captured, sms_consent_captured, source_url, referrer,
                                 utm_source, utm_medium, utm_campaign, utm_content, utm_term)
      values (${workspaceId}, ${subscriberId}, ${w.id}, ${input.versionId}, ${w.signup_page_id}, ${input.submissionKey}, ${stepIndex},
              ${isNew}, ${Boolean(email)}, ${smsConsent}, ${source.url}, ${referrer},
              ${source.utm.utm_source ?? null}, ${source.utm.utm_medium ?? null}, ${source.utm.utm_campaign ?? null},
              ${source.utm.utm_content ?? null}, ${source.utm.utm_term ?? null})
      on conflict (workspace_id, submission_key, step_index) do nothing`;
    await tx`
      insert into widget_events (workspace_id, widget_id, widget_version_id, event_type, deduplication_key)
      values (${workspaceId}, ${w.id}, ${input.versionId}, 'submit', ${`submit:${input.submissionKey}:${stepIndex}`})
      on conflict (workspace_id, deduplication_key) do nothing`;

    const ref = `${input.submissionKey}:${stepIndex}`;
    await enqueueSubscriberSync(tx, workspaceId, subscriberId, isNew ? "created" : "updated", ref);
    await enqueue("webhooks.dispatch", { workspaceId, event: "popup.submitted", subscriberId, widgetId: w.id }, { workspaceId, idempotencyKey: `wh:popup.submitted:${ref}` }, tx);
    await enqueue(
      "automations.trigger",
      { workspaceId, event: "widget_submitted", subscriberId, widgetId: w.id, reference: ref },
      { workspaceId, idempotencyKey: `auto:widget:${w.id}:${ref}` },
      tx,
    );
    return { ok: true, subscriberId, pendingConfirmation, duplicate: false };
  });
}

interface ResolvedSubscriber {
  id: string;
  email_conflict: boolean;
  phone_conflict: boolean;
  /** Contact that already owns the phone number, when different from id. */
  phone_owner_id: string | null;
}

/**
 * Match conservatively. Prefer the contact from an earlier step of the same
 * submission, then email, then phone. If the email and phone belong to two
 * different contacts we do not merge them: the identifier owned by the other
 * contact is not attached (and SMS consent is not recorded against it).
 */
async function resolveSubscriber(tx: Tx, workspaceId: string, submissionKey: string, email: string | null, phone: string | null): Promise<ResolvedSubscriber | null> {
  const [prior] = await tx<{ subscriber_id: string }[]>`
    select subscriber_id from signup_events where workspace_id = ${workspaceId} and submission_key = ${submissionKey} and subscriber_id is not null
    order by step_index limit 1`;
  const byEmail = email
    ? (await tx<{ id: string; normalized_phone: string | null }[]>`select id, normalized_phone from subscribers where workspace_id = ${workspaceId} and normalized_email = ${email}`)[0]
    : undefined;
  const byPhone = phone
    ? (await tx<{ id: string; normalized_email: string | null }[]>`select id, normalized_email from subscribers where workspace_id = ${workspaceId} and normalized_phone = ${phone}`)[0]
    : undefined;
  const primaryId = prior?.subscriber_id ?? byEmail?.id ?? byPhone?.id;
  if (!primaryId) return null;
  return {
    id: primaryId,
    email_conflict: Boolean(byEmail && byEmail.id !== primaryId),
    phone_conflict: Boolean(byPhone && byPhone.id !== primaryId),
    phone_owner_id: byPhone && byPhone.id !== primaryId ? byPhone.id : null,
  };
}

export function stepById(spec: WidgetSpec, id: string): WidgetStep | undefined {
  return spec.steps.find((s) => s.id === id);
}
