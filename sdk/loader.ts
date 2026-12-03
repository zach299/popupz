/**
 * Website SDK loader. Kept small: fetches the site's manifest, evaluates
 * targeting/frequency/triggers, and lazily loads the renderer only when a
 * popup should display. No cookies, no fingerprinting, no cross-site storage.
 *
 * Install: <script async src=".../sdk/v1/signal.js" data-site="site_xxx"></script>
 * Optional: data-storage="local" | "session" | "none" (default "local").
 */
import { evaluateTargeting, resolveConflicts, detectDevice, type VisitorState } from "../src/lib/widget/targeting";
import { frequencyAllows, type WidgetHistory } from "../src/lib/widget/frequency";
import type { WidgetSpec } from "../src/lib/widget/schema";
import type { RenderedWidget, SubmitPayload, SubmitResult } from "../src/lib/widget/renderer";

interface ManifestWidget {
  id: string;
  versionId: string;
  priority: number;
  publishedAt: string;
  spec: WidgetSpec;
}
type RenderFn = (host: ShadowRoot, spec: WidgetSpec, opts: object) => RenderedWidget;

declare global {
  interface Window {
    __SIGNAL_RENDER__?: RenderFn;
    Signal?: SignalApi;
  }
}

interface SignalApi {
  version: string;
  open(widgetId: string): void;
  close(widgetId?: string): void;
  setStorage(mode: "local" | "session" | "none"): void;
}

(() => {
  if (window.Signal) return;
  const script = (document.currentScript as HTMLScriptElement | null) ?? document.querySelector<HTMLScriptElement>("script[data-site]");
  const siteId = script?.dataset.site;
  if (!script || !siteId) return;
  const base = new URL(script.src).origin;
  const rendererUrl = new URL("render.js", script.src).toString();
  let storageMode = (script.dataset.storage as "local" | "session" | "none") || "local";
  const memory: Record<string, string> = {};
  const KEY = "sg:v1";

  function store(): Storage | null {
    try {
      return storageMode === "local" ? localStorage : storageMode === "session" ? sessionStorage : null;
    } catch {
      return null;
    }
  }
  function read<T>(k: string, fallback: T): T {
    try {
      const raw = store()?.getItem(`${KEY}:${k}`) ?? memory[k];
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  }
  function write(k: string, v: unknown) {
    const s = JSON.stringify(v);
    memory[k] = s;
    try {
      store()?.setItem(`${KEY}:${k}`, s);
    } catch {
      /* storage unavailable */
    }
  }
  function rid(n = 16) {
    const a = new Uint8Array(n);
    crypto.getRandomValues(a);
    return Array.from(a, (b) => "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"[b % 62]).join("");
  }

  // Session: 30 minutes of inactivity. First-party, this site only.
  const now = Date.now();
  const sess = read<{ id: string; at: number; views: number }>("session", { id: "", at: 0, views: 0 });
  const visitor = read<{ first: number | null; sessions: number }>("visitor", { first: null, sessions: 0 });
  const newSession = !sess.id || now - sess.at > 30 * 60_000;
  if (newSession) {
    sess.id = rid();
    sess.views = 0;
    visitor.sessions += 1;
  }
  sess.views += 1;
  sess.at = now;
  visitor.first ??= now;
  write("session", sess);
  write("visitor", visitor);
  const vstate: VisitorState = { firstVisitAt: storageMode === "none" ? null : visitor.first, sessionPageViews: sess.views, returning: visitor.sessions > 1 };

  const touch = matchMedia("(pointer: coarse)").matches;
  const device = detectDevice(innerWidth, touch);
  const open = new Map<string, { w: RenderedWidget; host: HTMLElement }>();
  let manifest: ManifestWidget[] = [];
  let rendererPromise: Promise<RenderFn> | null = null;
  let blockingOpen = false;
  const queue: object[] = [];
  let flushTimer = 0;

  function history(id: string) {
    return read<WidgetHistory>(`h:${id}`, {});
  }
  function setHistory(id: string, patch: Partial<WidgetHistory>) {
    write(`h:${id}`, { ...history(id), ...patch });
  }

  function track(w: ManifestWidget, type: string, key = rid(12)) {
    queue.push({ widgetId: w.id, versionId: w.versionId, type, key, sessionId: storageMode === "none" ? null : sess.id, device });
    clearTimeout(flushTimer);
    flushTimer = window.setTimeout(flush, 1500);
  }
  function flush() {
    if (!queue.length) return;
    const body = JSON.stringify({ siteId, events: queue.splice(0, 20) });
    const url = `${base}/api/public/events`;
    if (!navigator.sendBeacon?.(url, new Blob([body], { type: "text/plain" }))) {
      fetch(url, { method: "POST", body, keepalive: true, headers: { "content-type": "application/json" }, credentials: "omit" }).catch(() => undefined);
    }
  }
  addEventListener("pagehide", flush);

  function loadRenderer(): Promise<RenderFn> {
    if (window.__SIGNAL_RENDER__) return Promise.resolve(window.__SIGNAL_RENDER__);
    rendererPromise ??= new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = rendererUrl;
      s.async = true;
      s.onload = () => (window.__SIGNAL_RENDER__ ? resolve(window.__SIGNAL_RENDER__) : reject(new Error("renderer missing")));
      s.onerror = () => reject(new Error("renderer failed to load"));
      document.head.appendChild(s);
    });
    return rendererPromise;
  }

  async function show(w: ManifestWidget, force = false) {
    if (open.has(w.id)) return;
    const blocking = w.spec.type === "modal" || w.spec.type === "fullscreen";
    if (blocking && blockingOpen && !force) return;
    let render: RenderFn;
    try {
      render = await loadRenderer();
    } catch {
      return;
    }
    const host = document.createElement("div");
    host.setAttribute("data-signal-widget", w.id);
    let mount: Element = document.body;
    if (w.spec.type === "inline") {
      const target = document.querySelector(`[data-signal-inline="${CSS.escape(w.id)}"]`) ?? document.querySelector("[data-signal-inline]:empty");
      if (!target) return;
      mount = target;
    }
    mount.appendChild(host);
    const root = host.attachShadow({ mode: "open" });
    const submissionKey = rid(24);
    if (blocking) blockingOpen = true;
    const rendered = render(root, w.spec, {
      onImpression: () => {
        setHistory(w.id, { lastShownAt: Date.now(), shownSessionId: sess.id });
        track(w, "impression", `${sess.id}:${w.id}:${submissionKey}`);
      },
      onFormStart: () => track(w, "form_start", `${submissionKey}:start`),
      onStepChange: (i: number) => track(w, "step_view", `${submissionKey}:step:${i}`),
      onClose: (reason: "dismiss" | "complete") => {
        if (reason === "dismiss") {
          setHistory(w.id, { lastDismissedAt: Date.now() });
          track(w, "dismiss", `${submissionKey}:dismiss`);
        }
        rendered.destroy();
        host.remove();
        open.delete(w.id);
        if (blocking) blockingOpen = false;
      },
      onSubmit: async (p: SubmitPayload): Promise<SubmitResult> => {
        try {
          const res = await fetch(`${base}/api/public/submit`, {
            method: "POST",
            credentials: "omit",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              widgetId: w.id,
              versionId: w.versionId,
              submissionKey,
              stepId: p.stepId,
              fields: p.fields,
              smsConsent: p.smsConsent,
              emailConsent: p.emailConsent,
              hp: p.hp,
              elapsedMs: p.elapsedMs,
              pageUrl: location.href,
              referrer: document.referrer,
            }),
          });
          const json = (await res.json().catch(() => ({}))) as { error?: { message?: string; details?: { fieldErrors?: Record<string, string> } } };
          if (!res.ok) return { ok: false, error: json.error?.message ?? "Something went wrong. Please try again.", fieldErrors: json.error?.details?.fieldErrors };
          if (p.final) setHistory(w.id, { submittedAt: Date.now() });
          return { ok: true };
        } catch {
          return { ok: false, error: "Network error. Please try again." };
        }
      },
    });
    open.set(w.id, { w: rendered, host });
  }

  function armTrigger(w: ManifestWidget) {
    const t = w.spec.display.trigger;
    const fire = () => void show(w);
    let type = t.type;
    if (type === "exit_intent" && touch) {
      if (t.mobileFallback === "none") return;
      type = t.mobileFallback;
    }
    switch (type) {
      case "immediate":
        fire();
        break;
      case "delay":
        setTimeout(fire, t.delaySeconds * 1000);
        break;
      case "scroll": {
        const onScroll = () => {
          const h = document.documentElement.scrollHeight - innerHeight;
          if (h <= 0 || (scrollY / h) * 100 >= t.scrollPercent) {
            removeEventListener("scroll", onScroll);
            fire();
          }
        };
        addEventListener("scroll", onScroll, { passive: true });
        onScroll();
        break;
      }
      case "exit_intent": {
        const onOut = (e: MouseEvent) => {
          if (!e.relatedTarget && e.clientY <= 8) {
            document.removeEventListener("mouseout", onOut);
            fire();
          }
        };
        // Give visitors a moment before exit intent arms.
        setTimeout(() => document.addEventListener("mouseout", onOut), 3000);
        break;
      }
      case "page_views":
        if (sess.views >= t.pageViews) fire();
        break;
      case "click": {
        const sel = t.clickSelector;
        document.addEventListener("click", (e) => {
          const el = (e.target as Element | null)?.closest?.(sel && /^[#.]/.test(sel) ? sel : `[data-signal-open="${sel ?? w.id}"]`);
          if (el) {
            e.preventDefault();
            void show(w, true);
          }
        });
        break;
      }
      default:
        break; // manual: window.Signal.open(id)
    }
  }

  function start(widgets: ManifestWidget[]) {
    manifest = widgets;
    const ctx = { url: location.href, referrer: document.referrer, viewportWidth: innerWidth, touch };
    const eligible = widgets.filter((w) => {
      if (!evaluateTargeting(w.spec.display, ctx, vstate).eligible) return false;
      return frequencyAllows(w.spec.display.frequency, history(w.id), sess.id).show;
    });
    const chosen = resolveConflicts(eligible.map((w) => ({ ...w, type: w.spec.type, position: w.spec.layout.position })));
    for (const w of chosen) armTrigger(w);
  }

  window.Signal = {
    version: "1",
    open: (id) => {
      const w = manifest.find((m) => m.id === id);
      if (w) void show(w, true);
    },
    close: (id) => {
      for (const [k, v] of open) {
        if (!id || k === id) {
          v.w.destroy();
          v.host.remove();
          open.delete(k);
        }
      }
      blockingOpen = false;
    },
    setStorage: (mode) => {
      storageMode = mode;
      if (mode === "none") {
        try {
          for (const k of Object.keys(localStorage)) if (k.startsWith(KEY)) localStorage.removeItem(k);
        } catch {
          /* ignore */
        }
      }
    },
  };

  fetch(`${base}/api/public/sites/${encodeURIComponent(siteId)}/manifest?u=${encodeURIComponent(location.origin + location.pathname)}`, { credentials: "omit" })
    .then((r) => (r.ok ? r.json() : { widgets: [] }))
    .then((m: { widgets: ManifestWidget[] }) => start(m.widgets ?? []))
    .catch(() => undefined);
})();
