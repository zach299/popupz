"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { devSignIn, getSessionUser, signOut, supabaseServer } from "@/lib/auth/session";
import { devAuthEnabled, env, supabaseAuthEnabled } from "@/lib/env";
import { enforceRateLimit } from "@/lib/http/rate-limit";
import { AppError } from "@/lib/http/errors";
import { createWorkspace } from "@/lib/workspace/service";
import { acceptInvite } from "@/lib/workspace/settings";
import { act, type ActionResult } from "../act";

const Email = z.string().trim().toLowerCase().email("Enter a valid email address.");

export async function devLoginAction(_: unknown, form: FormData): Promise<ActionResult> {
  const r = await act(async () => {
    if (!devAuthEnabled()) throw new AppError("forbidden", "Development sign-in is disabled.");
    const email = Email.parse(form.get("email"));
    await enforceRateLimit(`login:${email}`, 10, 60);
    await devSignIn(email, String(form.get("name") ?? "") || undefined);
    return null;
  });
  if (r.ok) redirect(String(form.get("next") || "/app"));
  return r;
}

export async function magicLinkAction(_: unknown, form: FormData): Promise<ActionResult<{ sent: true }>> {
  return act(async () => {
    if (!supabaseAuthEnabled()) throw new AppError("unavailable", "Email sign-in is not configured.");
    const email = Email.parse(form.get("email"));
    await enforceRateLimit(`magic:${email}`, 5, 300);
    const supabase = await supabaseServer();
    const next = String(form.get("next") || "/app");
    const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: `${env().APP_URL}/auth/callback?next=${encodeURIComponent(next)}` } });
    if (error) throw new AppError("unprocessable", "We couldn't send the sign-in link. Try again in a minute.");
    return { sent: true as const };
  });
}

export async function googleLoginAction(form: FormData) {
  if (!supabaseAuthEnabled()) return;
  const supabase = await supabaseServer();
  const next = String(form.get("next") || "/app");
  const { data } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${env().APP_URL}/auth/callback?next=${encodeURIComponent(next)}` } });
  if (data.url) redirect(data.url);
}

export async function logoutAction() {
  await signOut();
  redirect("/login");
}

const CreateWs = z.object({ name: z.string().trim().min(1, "Enter your company name.").max(120), website: z.string().trim().max(300).optional(), timezone: z.string().max(64).optional() });

export async function createWorkspaceAction(input: z.infer<typeof CreateWs>): Promise<ActionResult<{ slug: string }>> {
  return act(async () => {
    const user = await getSessionUser();
    if (!user) throw new AppError("unauthorized", "Sign in required.");
    await enforceRateLimit(`create-ws:${user.id}`, 5, 3600);
    const i = CreateWs.parse(input);
    const ws = await createWorkspace(user.id, { name: i.name, websiteUrl: i.website || null, timezone: i.timezone });
    return { slug: ws.slug };
  });
}

export async function acceptInviteAction(token: string): Promise<ActionResult<{ slug: string }>> {
  return act(async () => {
    const user = await getSessionUser();
    if (!user) throw new AppError("unauthorized", "Sign in required.");
    return { slug: await acceptInvite({ token, userId: user.id, email: user.email }) };
  });
}
