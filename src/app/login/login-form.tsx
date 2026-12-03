"use client";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { Notice } from "@/components/ui/misc";
import { devLoginAction, googleLoginAction, magicLinkAction } from "@/server/actions/auth";

export function LoginForm({ next, supabase, dev, error }: { next: string; supabase: boolean; dev: boolean; error?: string }) {
  const [magic, magicAction, magicPending] = useActionState(magicLinkAction, null);
  const [devState, devAction, devPending] = useActionState(devLoginAction, null);
  return (
    <div className="space-y-6">
      {error && <Notice tone="danger" title="Sign-in failed">That link is invalid or expired. Request a new one.</Notice>}
      {supabase && (
        <>
          {magic?.ok ? (
            <Notice tone="success" title="Check your email">We sent you a sign-in link. It expires in one hour.</Notice>
          ) : (
            <form action={magicAction} className="space-y-3">
              <input type="hidden" name="next" value={next} />
              <Field label="Work email" htmlFor="email" error={magic && !magic.ok ? magic.error : undefined}>
                <Input id="email" name="email" type="email" autoComplete="email" required placeholder="you@company.com" />
              </Field>
              <Button className="w-full" disabled={magicPending}>{magicPending ? "Sending…" : "Email me a sign-in link"}</Button>
            </form>
          )}
          <form action={googleLoginAction}>
            <input type="hidden" name="next" value={next} />
            <Button variant="secondary" className="w-full">Continue with Google</Button>
          </form>
        </>
      )}
      {dev && (
        <div className={supabase ? "border-t border-border pt-6" : ""}>
          <Notice tone="warning" title="Development sign-in" className="mb-4">
            Authentication isn&apos;t configured, so you can sign in with any email. This is disabled in production.
          </Notice>
          <form action={devAction} className="space-y-3">
            <input type="hidden" name="next" value={next} />
            <Field label="Email" htmlFor="dev-email" error={devState && !devState.ok ? devState.error : undefined}>
              <Input id="dev-email" name="email" type="email" required placeholder="you@company.com" defaultValue="demo@example.com" />
            </Field>
            <Button className="w-full" disabled={devPending}>{devPending ? "Signing in…" : "Continue"}</Button>
          </form>
        </div>
      )}
      {!supabase && !dev && <Notice tone="danger" title="Sign-in unavailable">Authentication is not configured for this deployment.</Notice>}
    </div>
  );
}
