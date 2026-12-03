import { execFileSync } from "node:child_process";

/** Seeds (or re-seeds) the fictional demo workspace the tests sign into. */
export default function globalSetup() {
  if (process.env.NODE_ENV === "production") throw new Error("e2e must not run against production");
  execFileSync("npx", ["tsx", "scripts/seed.ts"], { stdio: "inherit" });
}
