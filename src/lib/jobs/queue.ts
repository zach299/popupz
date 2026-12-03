import { hostname } from "node:os";
import { db, json, type Sql, type Tx } from "@/lib/db";
import { logger } from "@/lib/logger";

/**
 * Durable Postgres-backed job queue.
 *
 * - Jobs are rows in `jobs`; workers claim with FOR UPDATE SKIP LOCKED.
 * - Optional idempotency keys make enqueueing safe to repeat.
 * - Failures retry with exponential backoff; after max_attempts a job is
 *   marked `dead` (dead-letter) and surfaced in the admin dashboard.
 * - Long-running "running" jobs whose lock is stale are re-queued.
 *
 * The same handlers can be moved onto Trigger.dev later: each handler is a
 * plain async function of its payload (see docs/architecture.md).
 */

export interface EnqueueOptions {
  workspaceId?: string | null;
  runAt?: Date;
  idempotencyKey?: string;
  maxAttempts?: number;
}

export async function enqueue(type: string, payload: Record<string, unknown>, opts: EnqueueOptions = {}, sql: Sql | Tx = db()) {
  const [row] = await sql<{ id: string }[]>`
    insert into jobs (workspace_id, type, payload, run_at, idempotency_key, max_attempts)
    values (${opts.workspaceId ?? null}, ${type}, ${json(payload)}, ${opts.runAt ?? new Date()},
            ${opts.idempotencyKey ?? null}, ${opts.maxAttempts ?? 8})
    on conflict (idempotency_key) do nothing
    returning id`;
  return row?.id ?? null;
}

export class RetryableError extends Error {
  constructor(
    message: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

/** Throw to fail a job permanently without retries. */
export class PermanentError extends Error {}

export type JobHandler = (payload: Record<string, unknown>, job: JobRow) => Promise<void>;

export interface JobRow {
  id: string;
  workspace_id: string | null;
  type: string;
  payload: Record<string, unknown>;
  attempts: number;
  max_attempts: number;
}

export function backoffSeconds(attempt: number) {
  // 15s, 30s, 1m, 2m, 4m ... capped at 1h, with jitter.
  const base = Math.min(3600, 15 * 2 ** Math.max(0, attempt - 1));
  return Math.round(base * (0.8 + Math.random() * 0.4));
}

const workerId = `${hostname()}:${process.pid}`;

export async function claimJobs(limit: number, types?: string[]): Promise<JobRow[]> {
  // Recover jobs whose worker died mid-run.
  await db()`
    update jobs set status = 'queued', locked_at = null, locked_by = null
    where status = 'running' and locked_at < now() - interval '10 minutes'`;
  return db()<JobRow[]>`
    update jobs set status = 'running', locked_at = now(), locked_by = ${workerId}, attempts = attempts + 1
    where id in (
      select id from jobs
      where status = 'queued' and run_at <= now()
        ${types?.length ? db()`and type = any(${types})` : db()``}
      order by run_at
      limit ${limit}
      for update skip locked
    )
    returning id, workspace_id, type, payload, attempts, max_attempts`;
}

export async function runJob(job: JobRow, handlers: Record<string, JobHandler>) {
  const handler = handlers[job.type];
  if (!handler) {
    await db()`update jobs set status = 'dead', last_error = ${`no handler for ${job.type}`}, completed_at = now() where id = ${job.id}`;
    return;
  }
  try {
    await handler(job.payload, job);
    await db()`update jobs set status = 'succeeded', completed_at = now(), locked_at = null, last_error = null where id = ${job.id}`;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const permanent = err instanceof PermanentError;
    if (permanent || job.attempts >= job.max_attempts) {
      logger.error("job dead", { jobId: job.id, type: job.type, error: message });
      await db()`update jobs set status = ${permanent ? "failed" : "dead"}, last_error = ${message.slice(0, 2000)}, completed_at = now(), locked_at = null where id = ${job.id}`;
      return;
    }
    const delay = err instanceof RetryableError && err.retryAfterSeconds ? err.retryAfterSeconds : backoffSeconds(job.attempts);
    logger.warn("job retry", { jobId: job.id, type: job.type, attempt: job.attempts, delay, error: message });
    await db()`
      update jobs set status = 'queued', run_at = now() + make_interval(secs => ${delay}),
        last_error = ${message.slice(0, 2000)}, locked_at = null, locked_by = null
      where id = ${job.id}`;
  }
}

/** Process ready jobs until none remain or the budget is exhausted. */
export async function drainJobs(handlers: Record<string, JobHandler>, opts: { maxJobs?: number; types?: string[]; batch?: number } = {}) {
  const max = opts.maxJobs ?? 500;
  let processed = 0;
  while (processed < max) {
    const jobs = await claimJobs(Math.min(opts.batch ?? 10, max - processed), opts.types);
    if (!jobs.length) break;
    for (const job of jobs) {
      await runJob(job, handlers);
      processed++;
    }
  }
  return processed;
}

export async function cancelJobs(where: { type: string; key: string; value: string }) {
  await db()`
    update jobs set status = 'canceled', completed_at = now()
    where status = 'queued' and type = ${where.type} and payload ->> ${where.key} = ${where.value}`;
}
