import { z } from "zod";
import type { NextRequest } from "next/server";
import { readJson, route } from "@/lib/http/api";
import { sseResponse } from "@/lib/http/sse";
import { assertCan, workspaceFromRequest } from "@/lib/workspace/access";
import { editWidgetWithAi } from "@/lib/ai/generator";

const Body = z.object({ prompt: z.string().trim().min(1).max(4000) });

/** Stream an AI edit of a popup. The result is saved as a new draft version; the live version never changes. */
export const POST = route<{ ws: string; id: string }>(async (req: NextRequest, { params }) => {
  const c = await workspaceFromRequest(params.ws);
  assertCan(c, "widgets.edit");
  const { prompt } = await readJson(req, Body);
  return sseResponse(async (emit, signal) => {
    let explanation = "";
    const r = await editWidgetWithAi({
      workspaceId: c.workspace.id,
      userId: c.user.id,
      widgetId: params.id,
      prompt,
      signal,
      onText: (d) => {
        // Stream only the human-readable explanation (before the JSON block).
        if (explanation.includes("```")) return;
        explanation += d;
        const visible = explanation.split("```")[0]!;
        emit("delta", { text: visible });
      },
    });
    return { explanation: r.explanation, versionId: r.version.id, versionNumber: r.version.version_number, spec: r.spec, status: r.status };
  }, req.signal);
});
