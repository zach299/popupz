import { db, json } from "@/lib/db";
import { AppError } from "@/lib/http/errors";
import { enforceRateLimit } from "@/lib/http/rate-limit";
import { entitlements } from "@/lib/billing/entitlements";
import { brandInput, profileFromRow, type BrandProfileRow } from "@/lib/brand/profile";
import { formatIssues, parseSpec, type WidgetSpec } from "@/lib/widget/schema";
import { createWidget, getVersion, getWidget, normalizeSpec, saveVersion } from "@/lib/widget/service";
import { logger } from "@/lib/logger";
import { aiProvider } from "./index";
import { DESIGNER_SYSTEM_PROMPT } from "./prompts";
import { AiError, type AiUsage, type ChatTurn } from "./types";

/** Extract the JSON spec and the explanation from a model response. */
export function parseDesignResponse(text: string): { explanation: string; json: unknown | null; parseError?: string } {
  const fence = /```(?:json)?\s*([\s\S]*?)```/g;
  let match: RegExpExecArray | null;
  let last: string | null = null;
  let firstFenceAt = -1;
  while ((match = fence.exec(text))) {
    last = match[1]!;
    if (firstFenceAt < 0) firstFenceAt = match.index;
  }
  let raw = last;
  if (!raw) {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) raw = text.slice(start, end + 1);
  }
  const explanation = (firstFenceAt >= 0 ? text.slice(0, firstFenceAt) : raw ? text.slice(0, text.indexOf(raw)) : text).trim().slice(0, 1000);
  if (!raw) return { explanation, json: null, parseError: "No JSON found in response" };
  try {
    return { explanation, json: JSON.parse(raw) };
  } catch (e) {
    return { explanation, json: null, parseError: e instanceof Error ? e.message : "Invalid JSON" };
  }
}

export async function checkQuota(workspaceId: string, userId: string) {
  await enforceRateLimit(`ai:user:${userId}`, 20, 60);
  await enforceRateLimit(`ai:ws:${workspaceId}`, 60, 60);
  const ent = await entitlements(workspaceId);
  const [row] = await db()<{ n: number }[]>`
    select count(*)::int as n from ai_generations
    where workspace_id = ${workspaceId} and created_at >= date_trunc('month', now()) and status <> 'rejected'`;
  if ((row?.n ?? 0) >= ent.aiGenerationsPerMonth) {
    throw new AppError(
      "payment_required",
      ent.plan === "free"
        ? `You've used all ${ent.aiGenerationsPerMonth} AI generations included in preview mode this month. Start a trial for more.`
        : `You've reached this month's AI generation allowance (${ent.aiGenerationsPerMonth}). It resets on the 1st.`,
    );
  }
}

export async function recordGeneration(p: {
  workspaceId: string;
  userId: string;
  kind: string;
  status: "succeeded" | "repaired" | "failed" | "rejected";
  usage: AiUsage[];
  error?: string;
  startedAt: number;
}) {
  const input = p.usage.reduce((a, u) => a + u.inputTokens, 0);
  const output = p.usage.reduce((a, u) => a + u.outputTokens, 0);
  const cost = p.usage.reduce((a, u) => a + u.costMicros, 0);
  const provider = p.usage[0]?.provider ?? "mock";
  const model = p.usage[0]?.model ?? "unknown";
  const [gen] = await db()<{ id: string }[]>`
    insert into ai_generations (workspace_id, user_id, kind, provider, model, status, input_tokens, output_tokens, cost_micros, error, duration_ms)
    values (${p.workspaceId}, ${p.userId}, ${p.kind}, ${provider}, ${model}, ${p.status}, ${input}, ${output}, ${cost},
            ${p.error?.slice(0, 1000) ?? null}, ${Date.now() - p.startedAt})
    returning id`;
  if (cost > 0) {
    await db()`
      insert into usage_ledger (workspace_id, usage_type, quantity, amount_micros, external_reference, idempotency_key, metadata)
      values (${p.workspaceId}, 'ai_generation', ${input + output}, ${cost}, ${gen!.id}, ${`ai:${gen!.id}`}, ${json({ model, input, output })})
      on conflict do nothing`;
  }
  return { inputTokens: input, outputTokens: output, costMicros: cost };
}

async function brandFor(workspaceId: string) {
  const [ws] = await db()<{ name: string }[]>`select name from workspaces where id = ${workspaceId}`;
  const [row] = await db()<BrandProfileRow[]>`select * from brand_profiles where workspace_id = ${workspaceId}`;
  return brandInput(ws?.name ?? "Company", profileFromRow(row));
}

function userMessage(parts: { brand: unknown; currentSpec?: WidgetSpec | null; request: string; assets?: string[] }) {
  // Untrusted inputs are wrapped in tags; the system prompt says to treat them as data.
  return [
    `<brand_profile>${JSON.stringify(parts.brand)}</brand_profile>`,
    parts.assets?.length ? `<available_assets>${JSON.stringify(parts.assets)}</available_assets>` : "",
    parts.currentSpec ? `<current_spec>${JSON.stringify(parts.currentSpec)}</current_spec>` : "",
    `<request>${parts.request.slice(0, 4000)}</request>`,
    parts.currentSpec
      ? "Edit the current spec to satisfy the request. Preserve everything the request does not mention."
      : "Design a new popup for this request.",
  ]
    .filter(Boolean)
    .join("\n");
}

export interface DesignOutcome {
  spec: WidgetSpec;
  explanation: string;
  status: "succeeded" | "repaired";
  policyChanges: string[];
  usage: { inputTokens: number; outputTokens: number; costMicros: number };
}

/**
 * Run the designer with bounded validation repair:
 *   1. generate → parse → validate
 *   2. on failure, one repair attempt with the validation errors
 *   3. on failure again, throw (caller keeps the previous valid version)
 */
export async function runDesigner(params: {
  workspaceId: string;
  userId: string;
  newsletterId: string | null;
  request: string;
  currentSpec?: WidgetSpec | null;
  history?: ChatTurn[];
  onText?: (delta: string) => void;
  signal?: AbortSignal;
}): Promise<DesignOutcome> {
  const startedAt = Date.now();
  await checkQuota(params.workspaceId, params.userId);
  const provider = aiProvider();
  const brand = await brandFor(params.workspaceId);
  const assets = [brand.logoUrl].filter((x): x is string => Boolean(x));
  const messages: ChatTurn[] = [
    ...(params.history ?? []).slice(-8),
    { role: "user", content: userMessage({ brand, currentSpec: params.currentSpec, request: params.request, assets }) },
  ];
  const usage: AiUsage[] = [];
  let status: "succeeded" | "repaired" = "succeeded";
  try {
    let streamedExplanation = true;
    const first = await provider.complete({
      system: DESIGNER_SYSTEM_PROMPT,
      messages,
      maxTokens: 16000,
      signal: params.signal,
      onText: (delta) => {
        // Only stream the explanation, not the JSON body.
        if (!streamedExplanation) return;
        if (delta.includes("```")) {
          streamedExplanation = false;
          const before = delta.split("```")[0];
          if (before) params.onText?.(before);
          return;
        }
        params.onText?.(delta);
      },
    });
    usage.push(first.usage);
    if (first.stopReason === "max_tokens") throw new AiError("The design was too large to generate. Try a simpler request.", "invalid_output");
    let parsed = parseDesignResponse(first.text);
    let validation = parsed.json ? parseSpec(parsed.json) : null;

    if (!validation?.success) {
      status = "repaired";
      const errors = validation ? formatIssues(validation.error) : (parsed.parseError ?? "Invalid JSON");
      logger.warn("ai design failed validation; repairing", { workspaceId: params.workspaceId, errors });
      const repair = await provider.complete({
        system: DESIGNER_SYSTEM_PROMPT,
        messages: [
          ...messages,
          { role: "assistant", content: first.text.slice(0, 60_000) },
          {
            role: "user",
            content: `<validation_errors>${errors}</validation_errors>\n${params.currentSpec ? `<current_spec>${JSON.stringify(params.currentSpec)}</current_spec>\n` : ""}Your spec failed validation. Return a corrected complete spec in the same response format. Fix only what the errors require.`,
          },
        ],
        maxTokens: 16000,
        signal: params.signal,
      });
      usage.push(repair.usage);
      const repaired = parseDesignResponse(repair.text);
      parsed = { ...repaired, explanation: parsed.explanation || repaired.explanation };
      validation = repaired.json ? parseSpec(repaired.json) : null;
      if (!validation?.success) {
        throw new AiError(
          `The AI produced a design that didn't pass validation, so your previous version was kept. ${validation ? formatIssues(validation.error, 3) : (repaired.parseError ?? "")}`.trim(),
          "invalid_output",
        );
      }
    }

    // Consent policy is enforced deterministically after the model.
    const normalized = await normalizeSpec(params.workspaceId, params.newsletterId, {
      ...validation.data,
      // Consent text is platform-managed; never trust the model's copy of it.
      consent: params.currentSpec?.consent ?? validation.data.consent,
    });
    const totals = await recordGeneration({ workspaceId: params.workspaceId, userId: params.userId, kind: params.currentSpec ? "widget.edit" : "widget.create", status, usage, startedAt });
    return { spec: normalized.spec, explanation: parsed.explanation || "Updated the design.", status, policyChanges: normalized.policyChanges, usage: totals };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await recordGeneration({ workspaceId: params.workspaceId, userId: params.userId, kind: "widget", status: "failed", usage, error: message, startedAt });
    if (err instanceof AiError || err instanceof AppError) throw err;
    throw new AiError("Generation failed. Your previous version was kept.", "provider");
  }
}

async function conversationFor(workspaceId: string, widgetId: string) {
  const [c] = await db()<{ id: string }[]>`select id from ai_conversations where workspace_id = ${workspaceId} and widget_id = ${widgetId} order by created_at limit 1`;
  if (c) return c.id;
  const [n] = await db()<{ id: string }[]>`insert into ai_conversations (workspace_id, widget_id) values (${workspaceId}, ${widgetId}) returning id`;
  return n!.id;
}

async function historyFor(conversationId: string): Promise<ChatTurn[]> {
  const rows = await db()<{ role: "user" | "assistant"; content: string }[]>`
    select role, content from ai_messages where conversation_id = ${conversationId} and generation_status <> 'failed'
    order by created_at desc limit 8`;
  return rows.reverse().map((r) => ({ role: r.role, content: r.content.slice(0, 2000) }));
}

/** Conversational edit of an existing widget; saves a new draft version on success. */
export async function editWidgetWithAi(params: { workspaceId: string; userId: string; widgetId: string; prompt: string; onText?: (d: string) => void; signal?: AbortSignal }) {
  const widget = await getWidget(params.workspaceId, params.widgetId);
  if (!widget.draft_version_id) throw new AppError("conflict", "This popup has no draft to edit.");
  const current = await getVersion(params.workspaceId, widget.draft_version_id);
  const conversationId = await conversationFor(params.workspaceId, widget.id);
  const history = await historyFor(conversationId);
  await db()`
    insert into ai_messages (workspace_id, conversation_id, role, content, created_by)
    values (${params.workspaceId}, ${conversationId}, 'user', ${params.prompt.slice(0, 4000)}, ${params.userId})`;
  try {
    const outcome = await runDesigner({
      workspaceId: params.workspaceId,
      userId: params.userId,
      newsletterId: widget.newsletter_id,
      request: params.prompt,
      currentSpec: current.specification_json,
      history,
      onText: params.onText,
      signal: params.signal,
    });
    const { version } = await saveVersion({
      workspaceId: params.workspaceId,
      widgetId: widget.id,
      userId: params.userId,
      spec: outcome.spec,
      source: "ai",
      summary: params.prompt.slice(0, 200),
    });
    const [msg] = await db()<{ id: string; created_at: Date }[]>`
      insert into ai_messages (workspace_id, conversation_id, role, content, generation_status, widget_version_id, token_usage)
      values (${params.workspaceId}, ${conversationId}, 'assistant', ${outcome.explanation}, ${outcome.status === "repaired" ? "repaired" : "complete"},
              ${version.id}, ${json(outcome.usage)})
      returning id, created_at`;
    return { ...outcome, version, messageId: msg!.id };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Generation failed.";
    await db()`
      insert into ai_messages (workspace_id, conversation_id, role, content, generation_status)
      values (${params.workspaceId}, ${conversationId}, 'assistant', ${message.slice(0, 1000)}, 'failed')`;
    throw err;
  }
}

/** Create a brand-new widget from a natural-language prompt. */
export async function createWidgetWithAi(params: { workspaceId: string; userId: string; prompt: string; kind?: "popup" | "signup_page"; newsletterId?: string | null; onText?: (d: string) => void }) {
  const prompt = params.kind === "signup_page" && !/page/i.test(params.prompt) ? `${params.prompt} (hosted signup page)` : params.prompt;
  const outcome = await runDesigner({
    workspaceId: params.workspaceId,
    userId: params.userId,
    newsletterId: params.newsletterId ?? null,
    request: prompt,
    onText: params.onText,
  });
  const spec = params.kind === "signup_page" ? { ...outcome.spec, type: "page" as const, layout: { ...outcome.spec.layout, position: "inline" as const } } : outcome.spec;
  const widget = await createWidget({
    workspaceId: params.workspaceId,
    userId: params.userId,
    name: spec.name,
    kind: params.kind ?? "popup",
    spec,
    newsletterId: params.newsletterId,
    source: "ai",
    summary: params.prompt.slice(0, 200),
  });
  const [conv] = await db()<{ id: string }[]>`select id from ai_conversations where widget_id = ${widget.id} limit 1`;
  if (conv) {
    await db()`
      insert into ai_messages (workspace_id, conversation_id, role, content, created_by)
      values (${params.workspaceId}, ${conv.id}, 'user', ${params.prompt.slice(0, 4000)}, ${params.userId})`;
    await db()`
      insert into ai_messages (workspace_id, conversation_id, role, content, generation_status, widget_version_id, token_usage)
      values (${params.workspaceId}, ${conv.id}, 'assistant', ${outcome.explanation}, 'complete', ${widget.draft_version_id}, ${json(outcome.usage)})`;
  }
  return { widget, explanation: outcome.explanation };
}
