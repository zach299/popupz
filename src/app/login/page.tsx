import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Logo } from "@/components/app/logo";
import { brand } from "@/lib/config/brand";
import { devAuthEnabled, supabaseAuthEnabled } from "@/lib/env";
import { getSessionUser } from "@/lib/auth/session";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };

async function LoginInner({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" && sp.next.startsWith("/") && !sp.next.startsWith("//") ? sp.next : "/app";
  if (await getSessionUser()) redirect(next);
  return <LoginForm next={next} supabase={supabaseAuthEnabled()} dev={devAuthEnabled()} error={typeof sp.error === "string" ? sp.error : undefined} />;
}

export default function LoginPage(props: PageProps<"/login">) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-4 py-16">
      <Link href="/" className="mb-10">
        <Logo className="text-lg" />
      </Link>
      <div className="w-full max-w-sm">
        <h1 className="text-center text-2xl font-semibold tracking-tight">Sign in to {brand.name}</h1>
        <p className="mt-2 text-center text-sm text-text-2">New here? Signing in creates your account.</p>
        <div className="mt-8">
          <Suspense fallback={<div className="h-40" />}>
            <LoginInner searchParams={props.searchParams} />
          </Suspense>
        </div>
        <p className="mt-8 text-center text-xs text-text-3">
          By continuing you agree to the <Link href="/terms" className="underline">Terms</Link> and <Link href="/privacy" className="underline">Privacy Policy</Link>.
        </p>
      </div>
    </main>
  );
}
