import Stripe from "stripe";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { AppError } from "@/lib/http/errors";
import { audit } from "@/lib/audit";
import { logger } from "@/lib/logger";
import { PLANS } from "./plans";

/**
 * Stripe billing. Entitlements change ONLY via verified webhooks (or
 * platform admins). In mock mode without Stripe keys, a clearly labeled
 * simulated trial can be started for local development and demos.
 */

let client: Stripe | null = null;
export function stripeConfigured() {
  return Boolean(env().STRIPE_SECRET_KEY && env().STRIPE_STARTER_PRICE_ID);
}
function stripe() {
  const key = env().STRIPE_SECRET_KEY;
  if (!key) throw new AppError("unavailable", "Billing is not configured.");
  client ??= new Stripe(key, { maxNetworkRetries: 2, appInfo: { name: "Signal" } });
  return client;
}

async function customerFor(workspaceId: string, email: string) {
  const [acct] = await db()<{ stripe_customer_id: string | null }[]>`select stripe_customer_id from billing_accounts where workspace_id = ${workspaceId}`;
  if (acct?.stripe_customer_id) return acct.stripe_customer_id;
  const [ws] = await db()<{ name: string }[]>`select name from workspaces where id = ${workspaceId}`;
  const customer = await stripe().customers.create({ email, name: ws?.name, metadata: { workspaceId } }, { idempotencyKey: `customer:${workspaceId}` });
  await db()`update billing_accounts set stripe_customer_id = ${customer.id} where workspace_id = ${workspaceId} and stripe_customer_id is null`;
  return customer.id;
}

export async function createCheckout(params: { workspaceId: string; workspaceSlug: string; userId: string; email: string }) {
  if (!stripeConfigured()) {
    if (env().SIGNAL_MOCK_MODE && !(env().NODE_ENV === "production")) return startMockTrial(params);
    throw new AppError("unavailable", "Billing is not configured yet.");
  }
  const customer = await customerFor(params.workspaceId, params.email);
  const base = env().APP_URL;
  const session = await stripe().checkout.sessions.create({
    mode: "subscription",
    customer,
    client_reference_id: params.workspaceId,
    line_items: [{ price: env().STRIPE_STARTER_PRICE_ID!, quantity: 1 }],
    subscription_data: { trial_period_days: PLANS.starter.trialDays, metadata: { workspaceId: params.workspaceId } },
    allow_promotion_codes: true,
    success_url: `${base}/app/${params.workspaceSlug}/settings/billing?checkout=success`,
    cancel_url: `${base}/app/${params.workspaceSlug}/settings/billing?checkout=canceled`,
    metadata: { workspaceId: params.workspaceId },
  });
  await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: "billing.checkout_started", resourceType: "billing", resourceId: session.id });
  return { url: session.url!, mock: false };
}

async function startMockTrial(params: { workspaceId: string; workspaceSlug: string; userId: string }) {
  const trialEnds = new Date(Date.now() + PLANS.starter.trialDays * 864e5);
  await db()`update workspaces set billing_status = 'trialing', plan = 'starter' where id = ${params.workspaceId}`;
  await db()`update billing_accounts set subscription_status = 'trialing', plan = 'starter', trial_ends_at = ${trialEnds}, current_period_end = ${trialEnds} where workspace_id = ${params.workspaceId}`;
  await audit({ workspaceId: params.workspaceId, actorId: params.userId, action: "billing.mock_trial_started", resourceType: "billing", metadata: { note: "Simulated trial (mock mode, no Stripe)" } });
  return { url: `${env().APP_URL}/app/${params.workspaceSlug}/settings/billing?checkout=mock`, mock: true };
}

export async function createPortal(params: { workspaceId: string; workspaceSlug: string }) {
  if (!stripeConfigured()) throw new AppError("unavailable", "Billing is not configured yet.");
  const [acct] = await db()<{ stripe_customer_id: string | null }[]>`select stripe_customer_id from billing_accounts where workspace_id = ${params.workspaceId}`;
  if (!acct?.stripe_customer_id) throw new AppError("conflict", "No billing account yet. Start a subscription first.");
  const session = await stripe().billingPortal.sessions.create({ customer: acct.stripe_customer_id, return_url: `${env().APP_URL}/app/${params.workspaceSlug}/settings/billing` });
  return { url: session.url };
}

export function verifyStripeEvent(rawBody: string, signature: string | null): Stripe.Event {
  const secret = env().STRIPE_WEBHOOK_SECRET;
  if (!secret || !signature) throw new AppError("unauthorized", "Missing signature.");
  try {
    return stripe().webhooks.constructEvent(rawBody, signature, secret);
  } catch {
    throw new AppError("unauthorized", "Invalid signature.");
  }
}

function mapStatus(s: Stripe.Subscription.Status): "trialing" | "active" | "past_due" | "canceled" | "preview" {
  switch (s) {
    case "trialing":
      return "trialing";
    case "active":
      return "active";
    case "past_due":
    case "unpaid":
      return "past_due";
    case "canceled":
    case "incomplete_expired":
      return "canceled";
    default:
      return "preview";
  }
}

async function applySubscription(sub: Stripe.Subscription, workspaceIdHint?: string | null) {
  const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const [acct] = await db()<{ workspace_id: string }[]>`
    select workspace_id from billing_accounts where stripe_customer_id = ${customerId} or workspace_id = ${workspaceIdHint ?? sub.metadata?.workspaceId ?? "00000000-0000-0000-0000-000000000000"}
    limit 1`;
  if (!acct) {
    logger.warn("stripe subscription for unknown customer");
    return;
  }
  const status = mapStatus(sub.status);
  const periodEnd = sub.items.data[0]?.current_period_end;
  await db()`
    update billing_accounts set stripe_customer_id = coalesce(stripe_customer_id, ${customerId}), stripe_subscription_id = ${sub.id},
      subscription_status = ${sub.status}, plan = ${status === "canceled" ? "free" : "starter"},
      current_period_end = ${periodEnd ? new Date(periodEnd * 1000) : null},
      trial_ends_at = ${sub.trial_end ? new Date(sub.trial_end * 1000) : null}, cancel_at_period_end = ${sub.cancel_at_period_end}
    where workspace_id = ${acct.workspace_id}`;
  await db()`
    update workspaces set billing_status = ${status === "canceled" ? "canceled" : status}, plan = ${status === "canceled" ? "free" : "starter"}
    where id = ${acct.workspace_id}`;
  await audit({ workspaceId: acct.workspace_id, actorType: "provider", action: "billing.subscription_updated", resourceType: "billing", resourceId: sub.id, metadata: { status: sub.status } });
}

/** Process a verified event exactly once. */
export async function handleStripeEvent(event: Stripe.Event) {
  const inserted = await db()`insert into stripe_events (id, type) values (${event.id}, ${event.type}) on conflict do nothing returning id`;
  if (!inserted.length) return { duplicate: true };
  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const s = event.data.object;
        if (s.subscription) {
          const sub = await stripe().subscriptions.retrieve(typeof s.subscription === "string" ? s.subscription : s.subscription.id);
          await applySubscription(sub, s.client_reference_id);
        }
        break;
      }
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
        await applySubscription(event.data.object);
        break;
      case "invoice.payment_failed": {
        const inv = event.data.object;
        const customerId = typeof inv.customer === "string" ? inv.customer : inv.customer?.id;
        if (customerId) {
          await db()`update workspaces set billing_status = 'past_due' where id = (select workspace_id from billing_accounts where stripe_customer_id = ${customerId})`;
        }
        break;
      }
      default:
        break;
    }
  } catch (err) {
    // Allow Stripe to retry: forget the event so it is processed next time.
    await db()`delete from stripe_events where id = ${event.id}`;
    throw err;
  }
  return { duplicate: false };
}
