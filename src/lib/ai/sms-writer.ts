import { z } from "zod";
import { AppError } from "@/lib/http/errors";
import { replaceSmartCharacters } from "@/lib/sms/segments";
import { validateTemplate } from "@/lib/sms/compose";
import { aiProvider } from "./index";
import { SMS_WRITER_SYSTEM_PROMPT } from "./prompts";
import { checkQuota, recordGeneration } from "./generator";
import { AiError } from "./types";

const Output = z.object({ variants: z.array(z.string().min(1).max(1000)).min(1).max(5) });

function escapeTag(s: string) {
  return s.replace(/</g, "‹").replace(/>/g, "›");
}

/** Suggest SMS newsletter copy. Suggestions are never sent automatically. */
export async function writeSms(params: { workspaceId: string; userId: string; instruction: string; draft?: string; context?: string }) {
  await checkQuota(params.workspaceId, params.userId);
  const startedAt = Date.now();
  const ai = aiProvider();
  const content = [
    `<instruction>${escapeTag(params.instruction.slice(0, 1000))}</instruction>`,
    params.draft ? `<draft>${escapeTag(params.draft.slice(0, 1600))}</draft>` : "",
    params.context ? `<context>${escapeTag(params.context.slice(0, 2000))}</context>` : "",
  ]
    .filter(Boolean)
    .join("\n");
  try {
    const result = await ai.complete({ system: SMS_WRITER_SYSTEM_PROMPT, maxTokens: 1200, messages: [{ role: "user", content }] });
    const text = result.text.trim();
    const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
    const parsed = Output.safeParse(JSON.parse(json || "{}"));
    await recordGeneration({ workspaceId: params.workspaceId, userId: params.userId, kind: "sms.write", status: parsed.success ? "succeeded" : "failed", usage: [result.usage], startedAt });
    if (!parsed.success) throw new AppError("unprocessable", "The AI returned an unexpected response. Try again.");
    return parsed.data.variants
      .map((v) => replaceSmartCharacters(v.trim()))
      .filter((v) => validateTemplate(v).length === 0)
      .slice(0, 3);
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err instanceof AiError) throw new AppError(err.kind === "rate_limited" ? "rate_limited" : "provider_error", err.kind === "refusal" ? "The AI declined this request." : "The AI service is unavailable. Try again shortly.");
    throw new AppError("unprocessable", "Couldn't generate suggestions. Try again.");
  }
}
