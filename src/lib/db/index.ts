import postgres from "postgres";
import { env } from "@/lib/env";

/**
 * Database access.
 *
 * - `db()` is the service connection. Use it only for system work (webhooks,
 *   background jobs, public widget endpoints) and always scope queries by
 *   workspace_id explicitly.
 * - `asUser(userId, fn)` runs `fn` in a transaction as the `authenticated`
 *   role with the user's id in request.jwt.claims, so Postgres row-level
 *   security enforces workspace isolation in addition to application checks.
 */

export type Sql = postgres.Sql<Record<string, unknown>>;
export type Tx = postgres.TransactionSql<Record<string, unknown>>;

const globalForDb = globalThis as unknown as { __signalSql?: Sql; __signalSqlUrl?: string };

export function db(): Sql {
  const url = env().DATABASE_URL;
  if (!globalForDb.__signalSql || globalForDb.__signalSqlUrl !== url) {
    globalForDb.__signalSql = postgres(url, {
      max: Number(process.env.DATABASE_POOL_SIZE ?? 10),
      idle_timeout: 20,
      onnotice: () => {},
      transform: { undefined: null },
      // Supabase's transaction pooler does not support prepared statements.
      prepare: process.env.DATABASE_PREPARE !== "false",
    }) as Sql;
    globalForDb.__signalSqlUrl = url;
  }
  return globalForDb.__signalSql;
}

export async function asUser<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) throw new Error("invalid user id");
  const claims = JSON.stringify({ sub: userId, role: "authenticated" });
  return db().begin(async (tx) => {
    await tx`select set_config('request.jwt.claims', ${claims}, true)`;
    await tx`set local role authenticated`;
    return fn(tx);
  }) as Promise<T>;
}

export async function closeDb() {
  if (globalForDb.__signalSql) {
    await globalForDb.__signalSql.end({ timeout: 5 });
    globalForDb.__signalSql = undefined;
  }
}

/** postgres.js json helper typed loosely for jsonb columns. */
export function json(value: unknown) {
  return db().json(value as postgres.JSONValue);
}
