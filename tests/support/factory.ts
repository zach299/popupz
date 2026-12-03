import { db } from "@/lib/db";
import { createWorkspace } from "@/lib/workspace/service";
import { createWidget, publishWidget } from "@/lib/widget/service";
import { buildTemplate, DEFAULT_BRAND } from "@/lib/widget/templates";
import { drainJobs } from "@/lib/jobs/queue";
import { jobHandlers } from "@/lib/jobs/handlers";

let n = 0;
export function uniq(prefix = "t") {
  n++;
  return `${prefix}${Date.now().toString(36)}${n}`;
}

export async function makeUser(email = `${uniq("u")}@example.com`) {
  const [u] = await db()<{ id: string }[]>`insert into users (email, name) values (${email}, 'Test User') returning id`;
  return u!.id;
}

/** A workspace with an active subscription, verified site and approved mock sender. */
export async function makeWorkspace(opts: { doubleOptIn?: boolean; name?: string } = {}) {
  const userId = await makeUser();
  const ws = await createWorkspace(userId, { name: opts.name ?? `Acme ${uniq()}`, websiteUrl: `https://${uniq("site")}.example.com` });
  await db()`update workspaces set billing_status = 'active', plan = 'starter' where id = ${ws.id}`;
  await db()`update sites set verification_status = 'verified', verified_at = now() where workspace_id = ${ws.id}`;
  await db()`update newsletters set double_opt_in = ${opts.doubleOptIn ?? true} where workspace_id = ${ws.id}`;
  const [sender] = await db()<{ id: string }[]>`
    insert into sms_senders (workspace_id, provider, mode, phone_number, registration_status, sending_status, business_name)
    values (${ws.id}, 'mock', 'mock', ${`+1555${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`}, 'approved', 'enabled', 'Acme')
    returning id`;
  const [nl] = await db()<{ id: string }[]>`select id from newsletters where workspace_id = ${ws.id} and is_default`;
  const [site] = await db()<{ domain: string }[]>`select domain from sites where workspace_id = ${ws.id}`;
  return { userId, workspaceId: ws.id, slug: ws.slug, senderId: sender!.id, newsletterId: nl!.id, domain: site!.domain };
}

export async function makePublishedPopup(w: { workspaceId: string; userId: string }) {
  const spec = buildTemplate("two_step", DEFAULT_BRAND);
  const widget = await createWidget({ workspaceId: w.workspaceId, userId: w.userId, name: "Test popup", spec });
  const pub = await publishWidget({ workspaceId: w.workspaceId, widgetId: widget.id, userId: w.userId });
  return { widgetId: widget.id, versionId: pub.versionId };
}

export async function runJobs() {
  // Run everything due now, including jobs scheduled slightly in the future (pacing).
  await db()`update jobs set run_at = now() where status = 'queued' and run_at <= now() + interval '1 hour' and type <> 'automations.run_step'`;
  let total = 0;
  for (let i = 0; i < 5; i++) {
    const n = await drainJobs(jobHandlers, { maxJobs: 1000 });
    total += n;
    const [r] = await db()<{ n: number }[]>`select count(*)::int as n from jobs where status = 'queued' and run_at <= now() + interval '1 hour' and type <> 'automations.run_step'`;
    if (!r?.n) break;
    await db()`update jobs set run_at = now() where status = 'queued' and run_at <= now() + interval '1 hour' and type <> 'automations.run_step'`;
  }
  return total;
}
