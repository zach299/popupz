import { io } from "next/cache";
import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { createServerClient } from "@supabase/ssr";
import { db } from "@/lib/db";
import { devAuthEnabled, env, supabaseAuthEnabled } from "@/lib/env";
import { hmacSha256, safeEqual } from "@/lib/crypto";

export interface SessionUser {
  id: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
}

const DEV_COOKIE = "sg_dev_session";
const DEV_TTL_SECONDS = 60 * 60 * 24 * 14;

function signDev(payload: string) {
  return hmacSha256(env().SESSION_SECRET, payload, "base64").replace(/=+$/, "");
}

export function encodeDevSession(userId: string, email: string) {
  const payload = Buffer.from(JSON.stringify({ uid: userId, email, exp: Math.floor(Date.now() / 1000) + DEV_TTL_SECONDS })).toString("base64url");
  return `${payload}.${signDev(payload)}`;
}

export function decodeDevSession(value: string | undefined): { uid: string; email: string } | null {
  if (!value) return null;
  const [payload, sig] = value.split(".");
  if (!payload || !sig || !safeEqual(sig, signDev(payload))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { uid: string; email: string; exp: number };
    if (data.exp < Date.now() / 1000) return null;
    return { uid: data.uid, email: data.email };
  } catch {
    return null;
  }
}

export async function supabaseServer() {
  const store = await cookies();
  return createServerClient(env().NEXT_PUBLIC_SUPABASE_URL!, env().NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Called from a Server Component; proxy.ts refreshes sessions.
        }
      },
    },
  });
}

async function upsertUser(id: string, email: string, name: string | null, avatarUrl: string | null): Promise<SessionUser> {
  const [row] = await db()<{ id: string; email: string; name: string | null; avatar_url: string | null }[]>`
    insert into users (id, email, name, avatar_url)
    values (${id}, ${email.toLowerCase()}, ${name}, ${avatarUrl})
    on conflict (id) do update set
      email = excluded.email,
      name = coalesce(users.name, excluded.name),
      avatar_url = coalesce(excluded.avatar_url, users.avatar_url)
    returning id, email, name, avatar_url`;
  return { id: row!.id, email: row!.email, name: row!.name, avatarUrl: row!.avatar_url };
}

/** The signed-in user, or null. Cached per request. */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  if (supabaseAuthEnabled()) {
    const supabase = await supabaseServer();
    const { data } = await supabase.auth.getUser();
    if (data.user?.email) {
      const meta = data.user.user_metadata as { full_name?: string; name?: string; avatar_url?: string };
      return upsertUser(data.user.id, data.user.email, meta.full_name ?? meta.name ?? null, meta.avatar_url ?? null);
    }
  }
  if (devAuthEnabled()) {
    const store = await cookies();
    await io(); // expiry check reads the clock
    const dev = decodeDevSession(store.get(DEV_COOKIE)?.value);
    if (dev) {
      const [row] = await db()<{ id: string; email: string; name: string | null; avatar_url: string | null }[]>`
        select id, email, name, avatar_url from users where id = ${dev.uid}`;
      if (row) return { id: row.id, email: row.email, name: row.name, avatarUrl: row.avatar_url };
    }
  }
  return null;
});

/** Dev-only sign in. Creates the user if necessary. */
export async function devSignIn(email: string, name?: string) {
  if (!devAuthEnabled()) throw new Error("dev auth disabled");
  const normalized = email.trim().toLowerCase();
  const [existing] = await db()<{ id: string }[]>`select id from users where lower(email) = ${normalized}`;
  const user = existing ?? (await db()<{ id: string }[]>`insert into users (email, name) values (${normalized}, ${name ?? null}) returning id`)[0]!;
  const store = await cookies();
  store.set(DEV_COOKIE, encodeDevSession(user.id, normalized), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: DEV_TTL_SECONDS,
  });
  return user.id;
}

export async function signOut() {
  const store = await cookies();
  store.delete(DEV_COOKIE);
  if (supabaseAuthEnabled()) {
    const supabase = await supabaseServer();
    await supabase.auth.signOut();
  }
}

export const DEV_SESSION_COOKIE = DEV_COOKIE;
