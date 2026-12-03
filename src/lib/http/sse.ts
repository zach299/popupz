import { AppError } from "./errors";
import { logger } from "@/lib/logger";

/**
 * Server-sent events helper. Emits:
 *   event: delta   data: {"text": "..."}       (model text as it streams)
 *   event: done    data: {...result}
 *   event: error   data: {"code","message"}
 */
export function sseResponse(run: (emit: (event: string, data: unknown) => void, signal: AbortSignal) => Promise<unknown>, signal: AbortSignal) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (event: string, data: unknown) => {
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          /* client went away */
        }
      };
      const keepAlive = setInterval(() => emit("ping", {}), 15_000);
      try {
        const result = await run(emit, signal);
        emit("done", result);
      } catch (err) {
        if (err instanceof AppError) emit("error", { code: err.code, message: err.message });
        else {
          logger.error("sse handler failed", { error: err });
          emit("error", { code: "internal", message: "Something went wrong. Your popup wasn't changed." });
        }
      } finally {
        clearInterval(keepAlive);
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" } });
}
