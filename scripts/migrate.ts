/**
 * Minimal migration runner for local Postgres / CI.
 * In Supabase-hosted environments you can instead run `supabase db push`,
 * which applies the same files in supabase/migrations.
 *
 * Usage: pnpm db:migrate            apply pending migrations
 *        pnpm db:reset              drop + recreate public/app schemas, then migrate
 */
import "dotenv/config";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is required");
  process.exit(1);
}

async function main() {
  const reset = process.argv.includes("--reset");
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  try {
    if (reset) {
      if (process.env.NODE_ENV === "production") throw new Error("refusing to reset in production");
      await sql.unsafe(`
        drop schema if exists public cascade;
        drop schema if exists app cascade;
        create schema public;
        grant usage on schema public to public;
      `);
      console.log("reset: schemas dropped");
    }
    await sql.unsafe(`
      create schema if not exists app;
      create table if not exists app.schema_migrations (
        name text primary key,
        applied_at timestamptz not null default now()
      );
    `);
    const dir = path.join(process.cwd(), "supabase", "migrations");
    const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    const applied = new Set(
      (await sql<{ name: string }[]>`select name from app.schema_migrations`).map((r) => r.name),
    );
    for (const file of files) {
      if (applied.has(file)) continue;
      const body = readFileSync(path.join(dir, file), "utf8");
      await sql.begin(async (tx) => {
        await tx.unsafe(body);
        await tx`insert into app.schema_migrations (name) values (${file})`;
      });
      console.log(`applied ${file}`);
    }
    console.log("migrations up to date");
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
