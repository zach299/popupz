"use client";

/** Minimal SSE client for POST endpoints (EventSource only supports GET). */
export async function streamAi<T>(url: string, body: unknown, handlers: { onDelta?: (text: string) => void; signal?: AbortSignal }): Promise<{ ok: true; data: T } | { ok: false; error: string; code?: string }> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: handlers.signal });
  } catch {
    return { ok: false, error: "Network error. Please try again." };
  }
  if (!res.ok || !res.body) {
    const j = (await res.json().catch(() => null)) as { error?: { message: string; code: string } } | null;
    return { ok: false, error: j?.error?.message ?? "Something went wrong.", code: j?.error?.code };
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      const event = /^event: (.*)$/m.exec(chunk)?.[1];
      const data = /^data: (.*)$/m.exec(chunk)?.[1];
      if (!event || data === undefined) continue;
      const parsed = JSON.parse(data);
      if (event === "delta") handlers.onDelta?.(parsed.text as string);
      else if (event === "done") return { ok: true, data: parsed as T };
      else if (event === "error") return { ok: false, error: parsed.message, code: parsed.code };
    }
  }
  return { ok: false, error: "The connection closed unexpectedly." };
}
