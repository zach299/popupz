/**
 * Background worker: polls the Postgres job queue.
 *   npx tsx scripts/worker.ts          # run continuously
 *   npx tsx scripts/worker.ts --once   # drain ready jobs and exit
 */
import { drainJobs } from "../src/lib/jobs/queue";
import { jobHandlers } from "../src/lib/jobs/handlers";
import { closeDb } from "../src/lib/db";
import { logger } from "../src/lib/logger";

const once = process.argv.includes("--once");
let stopping = false;
process.on("SIGINT", () => (stopping = true));
process.on("SIGTERM", () => (stopping = true));

async function main() {
  logger.info("worker started", { once });
  do {
    const n = await drainJobs(jobHandlers, { maxJobs: 200 }).catch((err) => {
      logger.error("worker loop error", { error: err instanceof Error ? err.message : String(err) });
      return 0;
    });
    if (once) break;
    if (n === 0) await new Promise((r) => setTimeout(r, 1000));
  } while (!stopping);
  await closeDb();
}

main();
