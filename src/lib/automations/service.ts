import { z } from "zod";
import { db, json } from "@/lib/db";
import { env } from "@/lib/env";
import { AppError, notFound } from "@/lib/http/errors";
import { enqueue } from "@/lib/jobs/queue";
import { audit } from "@/lib/audit";
import { randomToken } from "@/lib/crypto";
import { getSender, senderEligible } from "@/lib/sms/sender";
import { createOutboundMessage } from "@/lib/sms/send";
import { addUtm, extractUrls, renderTemplate, validateTemplate, withComplianceFooter } from "@/lib/sms/compose";

/**
 * Newsletter automations: short SMS sequences triggered by subscriber events.
 *
 * Loop prevention:
 * - Automations only react to subscriber lifecycle events (confirmation,
 *   form submission). Messages they send never emit trigger events.
 * - Each (automation, subscriber, trigger reference, step) runs at most once.
 * - A subscriber enters the same automation at most once per 24 hours.
 * Every send still goes through full eligibility checks at delivery time.
 */

export const TRIGGER_EVENTS = ["sms_confirmed", "widget_submitted"] as const;
export type TriggerEvent = (typeof TRIGGER_EVENTS)[number];

export const StepSchema = z.object({
  /** Minutes after the trigger. Ignored when `sendAt` is set. */
  delayMinutes: z.number().int().min(0).max(60 * 24 * 60).default(0),
  /** Absolute send time (e.g. an event reminder). Skipped if already past. */
  sendAt: z.string().datetime({ offset: true }).nullable().optional(),
  body: z.string().min(1).max(1000),
  /** Destination for {{link}} merge field. */
  link: z.string().url().max(2000).nullable().optional(),
});
export const TriggerSchema = z.object({
  event: z.enum(TRIGGER_EVENTS),
  widgetId: z.string().uuid().nullable().optional(),
});
export const ActionSchema = z.object({ steps: z.array(StepSchema).min(1).max(5), eventName: z.string().max(120).nullable().optional() });

export const AutomationInput = z.object({
  name: z.string().min(1).max(120),
  newsletterId: z.string().uuid(),
  template: z.string().max(40).nullable().optional(),
  trigger: TriggerSchema,
  action: ActionSchema,
  senderId: z.string().uuid().nullable().optional(),
});
export type AutomationInputT = z.infer<typeof AutomationInput>;

export interface AutomationRow {
  id: string;
  workspace_id: string;
  newsletter_id: string | null;
  name: string;
  template: string | null;
  trigger_configuration: z.infer<typeof TriggerSchema>;
  action_configuration: z.infer<typeof ActionSchema>;
  sender_id: string | null;
  status: "active" | "paused";
  created_at: Date;
  updated_at: Date;
}

export const AUTOMATION_TEMPLATES: Record<string, { label: string; description: string; build: (newsletterId: string) => AutomationInputT }> = {
  welcome_series: {
    label: "Welcome series",
    description: "A follow-up two days after someone confirms, pointing to your best recent issue.",
    build: (newsletterId) => ({
      name: "Welcome series",
      newsletterId,
      template: "welcome_series",
      trigger: { event: "sms_confirmed" },
      action: { steps: [{ delayMinutes: 60 * 48, body: "Hi {{first_name|there}}, glad you're reading {{newsletter_name}}. Here's a recent favorite: {{link}}", link: "https://example.com/archive" }] },
    }),
  },
  report_delivery: {
    label: "Report delivery",
    description: "Text the report link as soon as a subscriber confirms through a specific popup.",
    build: (newsletterId) => ({
      name: "Report delivery",
      newsletterId,
      template: "report_delivery",
      trigger: { event: "sms_confirmed" },
      action: { steps: [{ delayMinutes: 0, body: "Here's your copy of the report: {{link}}", link: "https://example.com/report.pdf" }] },
    }),
  },
  event_reminder: {
    label: "Event reminder",
    description: "Confirm a registration, then remind subscribers shortly before the event.",
    build: (newsletterId) => ({
      name: "Event reminder",
      newsletterId,
      template: "event_reminder",
      trigger: { event: "sms_confirmed" },
      action: {
        eventName: "Your event",
        steps: [
          { delayMinutes: 0, body: "You're on the list for {{event_name}}. We'll text you a reminder before it starts." },
          { delayMinutes: 0, sendAt: new Date(Date.now() + 7 * 864e5).toISOString(), body: "Reminder: {{event_name}} starts in one hour. Details: {{link}}", link: "https://example.com/event" },
        ],
      },
    }),
  },
};

export async function listAutomations(workspaceId: string) {
  return db()<AutomationRow[]>`select * from automations where workspace_id = ${workspaceId} order by created_at desc`;
}

export async function getAutomation(workspaceId: string, id: string) {
  const [a] = await db()<AutomationRow[]>`select * from automations where id = ${id} and workspace_id = ${workspaceId}`;
  if (!a) throw notFound("Automation");
  return a;
}

export async function saveAutomation(params: { workspaceId: string; userId: string; id?: string; input: AutomationInputT }) {
  const i = AutomationInput.parse(params.input);
  for (const s of i.action.steps) {
    const issues = validateTemplate(s.body);
    if (issues.length) throw new AppError("unprocessable", issues.map((x) => x.message).join(" "));
  }
  const [nl] = await db()`select 1 from newsletters where id = ${i.newsletterId} and workspace_id = ${params.workspaceId}`;
  if (!nl) throw notFound("Newsletter");
  if (i.trigger.widgetId) {
    const [w] = await db()`select 1 from widgets where id = ${i.trigger.widgetId} and workspace_id = ${params.workspaceId}`;
    if (!w) throw notFound("Popup");
  }
  if (params.id) {
    await getAutomation(params.workspaceId, params.id);
    const [a] = await db()<AutomationRow[]>`
      update automations set name = ${i.name}, newsletter_id = ${i.newsletterId}, template = ${i.template ?? null},
        trigger_configuration = ${json(i.trigger)}, action_configuration = ${json(i.action)}, sender_id = ${i.senderId ?? null}
      where id = ${params.id} returning *`;
    await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: "automation.updated", resourceType: "automation", resourceId: params.id });
    return a!;
  }
  const [a] = await db()<AutomationRow[]>`
    insert into automations (workspace_id, newsletter_id, name, template, trigger_configuration, action_configuration, sender_id, status)
    values (${params.workspaceId}, ${i.newsletterId}, ${i.name}, ${i.template ?? null}, ${json(i.trigger)}, ${json(i.action)}, ${i.senderId ?? null}, 'paused')
    returning *`;
  await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: "automation.created", resourceType: "automation", resourceId: a!.id });
  return a!;
}

export async function setAutomationStatus(params: { workspaceId: string; userId: string; id: string; status: "active" | "paused" }) {
  const a = await getAutomation(params.workspaceId, params.id);
  if (params.status === "active") {
    const sender = await getSender(params.workspaceId, a.sender_id);
    if (!sender || !senderEligible(sender)) throw new AppError("conflict", "Automations can be turned on once your SMS sender is approved for sending.");
  }
  await db()`update automations set status = ${params.status} where id = ${a.id}`;
  if (params.status === "paused") {
    await db()`update automation_runs set status = 'canceled', skip_reason = 'automation_paused', completed_at = now() where automation_id = ${a.id} and status = 'scheduled'`;
  }
  await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: `automation.${params.status === "active" ? "activated" : "paused"}`, resourceType: "automation", resourceId: a.id });
}

export async function deleteAutomation(params: { workspaceId: string; userId: string; id: string }) {
  const a = await getAutomation(params.workspaceId, params.id);
  await db()`delete from automations where id = ${a.id}`;
  await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: "automation.deleted", resourceType: "automation", resourceId: a.id });
}

interface TriggerPayload {
  workspaceId: string;
  event: TriggerEvent;
  subscriberId: string;
  newsletterId?: string;
  widgetId?: string;
  reference: string;
}

/** Job: a subscriber event happened. Sends the built-in welcome and starts matching automations. */
export async function handleTrigger(p: TriggerPayload) {
  if (p.event === "sms_confirmed" && p.newsletterId) await sendNewsletterWelcome(p.workspaceId, p.subscriberId, p.newsletterId);

  const automations = await db()<AutomationRow[]>`
    select * from automations where workspace_id = ${p.workspaceId} and status = 'active'
      and trigger_configuration ->> 'event' = ${p.event}`;
  let sourceWidgetId: string | null = p.widgetId ?? null;
  if (p.event === "sms_confirmed" && p.newsletterId && !sourceWidgetId) {
    const [ns] = await db()<{ source_widget_id: string | null }[]>`
      select source_widget_id from newsletter_subscriptions where subscriber_id = ${p.subscriberId} and newsletter_id = ${p.newsletterId}`;
    sourceWidgetId = ns?.source_widget_id ?? null;
  }
  for (const a of automations) {
    if (p.newsletterId && a.newsletter_id && a.newsletter_id !== p.newsletterId) continue;
    if (a.trigger_configuration.widgetId && a.trigger_configuration.widgetId !== sourceWidgetId) continue;
    const [recent] = await db()`
      select 1 from automation_runs where automation_id = ${a.id} and subscriber_id = ${p.subscriberId}
        and created_at > now() - interval '24 hours' and trigger_reference not like ${`${p.reference}:%`} limit 1`;
    if (recent) continue;
    const now = Date.now();
    for (const [index, step] of a.action_configuration.steps.entries()) {
      const at = step.sendAt ? new Date(step.sendAt) : new Date(now + step.delayMinutes * 60_000);
      if (step.sendAt && at.getTime() < now) continue;
      const [run] = await db()<{ id: string }[]>`
        insert into automation_runs (workspace_id, automation_id, subscriber_id, trigger_reference, status, step_index, scheduled_at)
        values (${p.workspaceId}, ${a.id}, ${p.subscriberId}, ${`${p.reference}:${index}`}, 'scheduled', ${index}, ${at})
        on conflict (automation_id, subscriber_id, trigger_reference) do nothing
        returning id`;
      if (run) await enqueue("automations.run_step", { runId: run.id }, { workspaceId: p.workspaceId, runAt: at, idempotencyKey: `autorun:${run.id}` });
    }
  }
}

async function sendNewsletterWelcome(workspaceId: string, subscriberId: string, newsletterId: string) {
  const [nl] = await db()<{ id: string; name: string; welcome_message: string | null }[]>`
    select id, name, welcome_message from newsletters where id = ${newsletterId} and workspace_id = ${workspaceId}`;
  if (!nl?.welcome_message) return;
  const sender = await getSender(workspaceId);
  if (!sender) return;
  const [ws] = await db()<{ name: string }[]>`select name from workspaces where id = ${workspaceId}`;
  const [s] = await db()<{ first_name: string | null }[]>`select first_name from subscribers where id = ${subscriberId}`;
  const body = withComplianceFooter(renderTemplate(nl.welcome_message, { first_name: s?.first_name, newsletter_name: nl.name, company_name: ws?.name }), {
    senderName: ws?.name ?? "",
    includeOptOut: true,
  });
  await createOutboundMessage(db(), {
    workspaceId,
    subscriberId,
    senderId: sender.id,
    kind: "transactional",
    body,
    newsletterId,
    idempotencyKey: `welcome:${newsletterId}:${subscriberId}`,
  });
}

/** Job: render and queue one automation step. */
export async function runAutomationStep(p: { runId: string }) {
  const [run] = await db()<{ id: string; workspace_id: string; automation_id: string; subscriber_id: string | null; step_index: number; status: string }[]>`
    select id, workspace_id, automation_id, subscriber_id, step_index, status from automation_runs where id = ${p.runId}`;
  if (!run || run.status !== "scheduled" || !run.subscriber_id) return;
  const [a] = await db()<AutomationRow[]>`select * from automations where id = ${run.automation_id}`;
  if (!a || a.status !== "active") {
    await db()`update automation_runs set status = 'canceled', skip_reason = 'automation_paused', completed_at = now() where id = ${run.id}`;
    return;
  }
  const step = a.action_configuration.steps[run.step_index];
  const sender = await getSender(run.workspace_id, a.sender_id);
  if (!step || !sender) {
    await db()`update automation_runs set status = 'failed', skip_reason = ${!step ? "step_missing" : "no_sender"}, completed_at = now() where id = ${run.id}`;
    return;
  }
  const [ws] = await db()<{ name: string }[]>`select name from workspaces where id = ${run.workspace_id}`;
  const [nl] = await db()<{ name: string }[]>`select name from newsletters where id = ${a.newsletter_id}`;
  const [s] = await db()<{ first_name: string | null; last_name: string | null; company: string | null; job_title: string | null; custom_fields: Record<string, unknown> }[]>`
    select first_name, last_name, company, job_title, custom_fields from subscribers where id = ${run.subscriber_id}`;
  const utm = { source: "sms", medium: "sms", campaign: a.template ?? "automation" };
  const links: { token: string; url: string }[] = [];
  const track = (url: string) => {
    const token = randomToken(10);
    links.push({ token, url: addUtm(url, utm) });
    return new URL(`/r/${token}`, env().APP_URL).toString();
  };
  let body = renderTemplate(step.body, {
    first_name: s?.first_name,
    last_name: s?.last_name,
    company: s?.company,
    job_title: s?.job_title,
    custom: s?.custom_fields,
    newsletter_name: nl?.name,
    company_name: ws?.name,
    event_name: a.action_configuration.eventName ?? undefined,
    link: step.link ?? undefined,
  });
  for (const url of extractUrls(body)) body = body.split(url).join(track(url));
  body = withComplianceFooter(body, { senderName: ws?.name ?? "", includeOptOut: true });
  await db().begin(async (tx) => {
    for (const l of links) {
      await tx`insert into tracked_links (workspace_id, automation_id, subscriber_id, redirect_token, destination_url)
               values (${run.workspace_id}, ${a.id}, ${run.subscriber_id}, ${l.token}, ${l.url})`;
    }
    await tx`update automation_runs set status = 'running' where id = ${run.id}`;
    await createOutboundMessage(tx, {
      workspaceId: run.workspace_id,
      subscriberId: run.subscriber_id,
      senderId: sender.id,
      kind: "marketing",
      body,
      automationRunId: run.id,
      newsletterId: a.newsletter_id,
      idempotencyKey: `automation:${run.id}`,
    });
  });
}
