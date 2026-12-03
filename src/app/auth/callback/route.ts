import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/lib/auth/session";
import { supabaseAuthEnabled } from "@/lib/env";

/** Supabase OAuth / magic link callback: exchange the code for a session. */
export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const nextParam = req.nextUrl.searchParams.get("next") ?? "/app";
  const next = nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "/app";
  if (!supabaseAuthEnabled() || !code) return NextResponse.redirect(new URL("/login?error=missing_code", req.url));
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return NextResponse.redirect(new URL("/login?error=exchange_failed", req.url));
  return NextResponse.redirect(new URL(next, req.url));
}
