import { z } from "zod";
import type { NextRequest } from "next/server";
import { readJson, route } from "@/lib/http/api";
import { sseResponse } from "@/lib/http/sse";
import { assertCan, workspaceFromRequest } from "@/lib/workspace/access";
import { createWidgetWithAi } from "@/lib/ai/generator";
import { createSignupPageRow } from "@/lib/signup-pages/service";

const Body = z.object({ prompt: z.string().trim().min(1).max(4000), kind: z.enum(["popup", "signup_page"]).default("popup"), newsletterId: z.string().uuid().nullable().optional() });

export const POST = route<{ ws: string }>(async (req: NextRequest, { params }) => {
  const c = await workspaceFromRequest(params.ws);
  assertCan(c, "widgets.edit");
  const body = await readJson(req, Body);
  return sseResponse(async (emit) => {
    let explanation = "";
    const r = await createWidgetWithAi({
      workspaceId: c.workspace.id,
      userId: c.user.id,
      prompt: body.prompt,
      kind: body.kind,
      newsletterId: body.newsletterId ?? null,
      onText: (d) => {
        if (explanation.includes("```")) return;
        explanation += d;
        emit("delta", { text: explanation.split("```")[0] });
      },
    });
    if (body.kind === "signup_page") await createSignupPageRow(c.workspace.id, r.widget.id, r.widget.name);
    return { id: r.widget.id, explanation: r.explanation };
  }, req.signal);
});
