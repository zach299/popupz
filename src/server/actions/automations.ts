"use server";
import { act, ctx, type ActionResult } from "../act";
import { AUTOMATION_TEMPLATES, AutomationInput, deleteAutomation, saveAutomation, setAutomationStatus, type AutomationInputT } from "@/lib/automations/service";
import { AppError } from "@/lib/http/errors";

export async function saveAutomationAction(slug: string, id: string | null, input: AutomationInputT): Promise<ActionResult<{ id: string }>> {
  return act(async () => {
    const c = await ctx(slug, "automations.manage");
    const a = await saveAutomation({ workspaceId: c.workspace.id, userId: c.user.id, id: id ?? undefined, input: AutomationInput.parse(input) });
    return { id: a.id };
  });
}

export async function createAutomationFromTemplateAction(slug: string, template: string, newsletterId: string): Promise<ActionResult<{ id: string }>> {
  return act(async () => {
    const c = await ctx(slug, "automations.manage");
    const t = AUTOMATION_TEMPLATES[template];
    if (!t) throw new AppError("validation_failed", "Unknown template.");
    const a = await saveAutomation({ workspaceId: c.workspace.id, userId: c.user.id, input: t.build(newsletterId) });
    return { id: a.id };
  });
}

export async function setAutomationStatusAction(slug: string, id: string, status: "active" | "paused"): Promise<ActionResult> {
  return act(async () => {
    const c = await ctx(slug, "automations.manage");
    await setAutomationStatus({ workspaceId: c.workspace.id, userId: c.user.id, id, status });
    return null;
  });
}

export async function deleteAutomationAction(slug: string, id: string): Promise<ActionResult> {
  return act(async () => {
    const c = await ctx(slug, "automations.manage");
    await deleteAutomation({ workspaceId: c.workspace.id, userId: c.user.id, id });
    return null;
  });
}
