import { execFileSync } from "node:child_process";

/** Reset and migrate the test database once per run. */
export default function setup() {
  const url = process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/signal_test";
  execFileSync("npx", ["tsx", "scripts/migrate.ts", "--reset"], { env: { ...process.env, DATABASE_URL: url, NODE_ENV: "test" }, stdio: "pipe" });
}
