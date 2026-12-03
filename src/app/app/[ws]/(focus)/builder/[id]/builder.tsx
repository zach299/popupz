"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUp, Check, Copy, ExternalLink, Laptop, Loader2, Monitor, RotateCcw, Smartphone, Sparkles, Tablet } from "lucide-react";
import { toast } from "sonner";
import type { WidgetSpec } from "@/lib/widget/schema";
import type { DeviceMode } from "@/lib/widget/renderer";
import { Button } from "@/components/ui/button";
import { StatusBadge, Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/misc";
import { Input, Textarea } from "@/components/ui/form";
import { streamAi } from "@/components/app/ai-stream";
import { cn } from "@/lib/cn";
import { relativeTime } from "@/lib/format";
import { publishAction, restoreAction, rollbackAction, saveSpecAction, setStatusAction, updateMetaAction } from "@/server/actions/widgets";
import { Preview } from "./preview";
import { ConsentPanel, ContentPanel, StylePanel, TargetingPanel, TriggerPanel } from "./config";

interface Props {
  slug: string;
  widget: { id: string; name: string; kind: "popup" | "signup_page"; status: string; newsletterId: string | null; activeVersionId: string | null; priority: number };
  draft: { id: string; number: number; spec: WidgetSpec };
  versions: { id: string; number: number; source: string; summary: string | null; createdAt: string; publishedAt: string | null }[];
  messages: { id: string; role: "user" | "assistant"; content: string; failed: boolean }[];
  newsletters: { id: string; name: string }[];
  site: { domain: string; verified: boolean; snippet: string } | null;
  pageUrl: string | null;
  pageSlug: string | null;
  planCanPublish: boolean;
  canPublish: boolean;
}

const SOURCE_LABELS: Record<string, string> = { ai: "AI edit", manual: "Manual edit", template: "From template", restore: "Restored", seed: "Demo" };

const SUGGESTIONS = ["Make the headline punchier", "Add a first name field", "Use a two-column layout with an image", "Make it feel more premium", "Shorten all the copy"];

export function Builder(p: Props) {
  const router = useRouter();
  const base = `/app/${p.slug}`;

  // Local working copy of the draft. When the server's draft changes for a
  // reason other than our own save (AI edit, restore), adopt it.
  const [spec, setSpecState] = useState(p.draft.spec);
  const [dirty, setDirty] = useState(false);
  const [knownDraftId, setKnownDraftId] = useState(p.draft.id);
  const [ownDraftId, setOwnDraftId] = useState<string | null>(null);
  if (p.draft.id !== knownDraftId) {
    setKnownDraftId(p.draft.id);
    if (p.draft.id !== ownDraftId) {
      setSpecState(p.draft.spec);
      setDirty(false);
    }
  }

  const [device, setDevice] = useState<DeviceMode>("desktop");
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  const [newsletterId, setNewsletterId] = useState(p.widget.newsletterId);

  const setSpec = useCallback((fn: (s: WidgetSpec) => WidgetSpec) => {
    setSpecState((s) => fn(s));
    setDirty(true);
  }, []);

  const save = useCallback(async (): Promise<boolean> => {
    if (!dirty) return true;
    setSaving(true);
    const r = await saveSpecAction(p.slug, p.widget.id, spec);
    setSaving(false);
    if (!r.ok) {
      toast.error(r.error);
      return false;
    }
    setOwnDraftId(r.data.versionId);
    setDirty(false);
    if (r.data.policyChanges.length) toast.info(`Saved with adjustments: ${r.data.policyChanges.slice(0, 2).join(" ")}`);
    router.refresh();
    return true;
  }, [dirty, p.slug, p.widget.id, spec, router]);

  // Autosave after a pause in editing.
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  }, [save]);
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => void saveRef.current(), 1500);
    return () => clearTimeout(t);
  }, [spec, dirty]);

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const draftIsLive = p.widget.activeVersionId === (ownDraftId ?? p.draft.id) && p.widget.status === "published" && !dirty;

  async function publish() {
    if (!(await save())) return;
    setPublishing(true);
    const r = await publishAction(p.slug, p.widget.id);
    setPublishing(false);
    if (!r.ok) return toast.error(r.error);
    toast.success(`Version ${r.data.versionNumber} is live.`);
    router.refresh();
    if (p.widget.kind === "popup" && !p.site?.verified) setInstallOpen(true);
  }

  const overlay = spec.type === "modal" || spec.type === "fullscreen";

  return (
    <div className="flex h-screen flex-col bg-bg">
      {/* Header */}
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-surface px-3">
        <Button asChild variant="ghost" size="icon" aria-label="Back">
          <Link href={p.widget.kind === "signup_page" ? `${base}/pages` : `${base}/popups`}>
            <ArrowLeft />
          </Link>
        </Button>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate font-semibold">{spec.name}</span>
            <StatusBadge status={p.widget.status} />
          </div>
          <div className="text-xs text-text-3">
            {saving ? "Saving…" : dirty ? "Unsaved changes" : `Draft v${p.draft.number}${draftIsLive ? " · live" : p.widget.activeVersionId ? " · differs from live" : ""}`}
          </div>
        </div>
        <div className="mx-auto flex items-center gap-1 rounded-lg bg-surface-2 p-1">
          {(
            [
              ["desktop", Monitor],
              ["tablet", Tablet],
              ["mobile", Smartphone],
            ] as const
          ).map(([d, Icon]) => (
            <button key={d} type="button" onClick={() => setDevice(d)} aria-label={`${d} preview`} aria-pressed={device === d} className={cn("rounded-md p-1.5 text-text-2 cursor-pointer", device === d && "bg-surface text-text shadow-sm")}>
              <Icon className="size-4" />
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          {p.pageUrl && p.widget.status === "published" && (
            <Button asChild variant="ghost" size="sm">
              <a href={p.pageUrl} target="_blank" rel="noreferrer">
                <ExternalLink /> View page
              </a>
            </Button>
          )}
          {p.widget.kind === "popup" && (
            <Button variant="ghost" size="sm" onClick={() => setInstallOpen(true)}>
              <Laptop /> Install
            </Button>
          )}
          {p.widget.status === "published" && p.canPublish && (
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                const r = await setStatusAction(p.slug, p.widget.id, "paused");
                if (!r.ok) return toast.error(r.error);
                toast.success("Paused. It's no longer shown to visitors.");
                router.refresh();
              }}
            >
              Pause
            </Button>
          )}
          <Button variant="secondary" size="sm" disabled={!dirty || saving} onClick={() => void save()}>
            {saving ? <Loader2 className="animate-spin" /> : null}Save
          </Button>
          {p.canPublish && (
            <Button variant="accent" size="sm" disabled={publishing || (draftIsLive && !dirty) || !p.planCanPublish} onClick={publish} title={!p.planCanPublish ? "Upgrade to publish" : undefined}>
              {publishing ? <Loader2 className="animate-spin" /> : null}
              {draftIsLive ? "Published" : p.widget.activeVersionId ? "Publish changes" : "Publish"}
            </Button>
          )}
        </div>
      </header>
      {!p.planCanPublish && (
        <div className="border-b border-border bg-warning-soft px-4 py-2 text-center text-[13px]">
          You can design and preview freely. <Link href={`${base}/settings/billing`} className="font-medium underline">Start your plan</Link> to publish.
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {/* Chat */}
        <Chat slug={p.slug} widgetId={p.widget.id} messages={p.messages} beforeSend={save} onResult={(s) => { setSpecState(s); setDirty(false); }} />

        {/* Preview */}
        <main className="flex min-w-0 flex-1 flex-col bg-surface-2/60 p-4">
          <div className="mb-3 flex items-center justify-center gap-1">
            {spec.steps.map((s, i) => (
              <button key={s.id} type="button" onClick={() => setStep(i)} className={cn("rounded-full px-3 py-1 text-xs font-medium cursor-pointer", step === i ? "bg-text text-white" : "text-text-2 hover:bg-surface")}>
                {i + 1}. {s.name || s.id}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1">
            <Preview key={overlay ? "overlay" : "flow"} spec={spec} device={device} step={step} onStepChange={setStep} />
          </div>
        </main>

        {/* Config */}
        <aside className="flex w-[340px] shrink-0 flex-col border-l border-border bg-surface">
          <Tabs defaultValue="content" className="flex min-h-0 flex-1 flex-col">
            <div className="border-b border-border p-2">
              <TabsList className="flex w-full flex-wrap">
                <TabsTrigger value="content">Content</TabsTrigger>
                <TabsTrigger value="style">Style</TabsTrigger>
                {p.widget.kind === "popup" && <TabsTrigger value="targeting">Targeting</TabsTrigger>}
                {p.widget.kind === "popup" && <TabsTrigger value="trigger">Trigger</TabsTrigger>}
                <TabsTrigger value="consent">Consent</TabsTrigger>
                <TabsTrigger value="versions">Versions</TabsTrigger>
              </TabsList>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <TabsContent value="content">
                <ContentPanel spec={spec} setSpec={setSpec} step={step} />
                {p.widget.kind === "signup_page" && <PageSlug slug={p.slug} widgetId={p.widget.id} initial={p.pageSlug ?? ""} />}
              </TabsContent>
              <TabsContent value="style">
                <StylePanel spec={spec} setSpec={setSpec} kind={p.widget.kind} />
              </TabsContent>
              <TabsContent value="targeting">
                <TargetingPanel spec={spec} setSpec={setSpec} />
              </TabsContent>
              <TabsContent value="trigger">
                <TriggerPanel spec={spec} setSpec={setSpec} />
              </TabsContent>
              <TabsContent value="consent">
                <ConsentPanel
                  spec={spec}
                  slug={p.slug}
                  newsletters={p.newsletters}
                  newsletterId={newsletterId}
                  onNewsletter={async (id) => {
                    setNewsletterId(id);
                    const r = await updateMetaAction(p.slug, p.widget.id, { newsletterId: id });
                    if (!r.ok) return toast.error(r.error);
                    // Re-save so the disclosure is regenerated for the new newsletter.
                    const s = await saveSpecAction(p.slug, p.widget.id, spec, "Changed newsletter");
                    if (!s.ok) return toast.error(s.error);
                    router.refresh();
                  }}
                />
              </TabsContent>
              <TabsContent value="versions">
                <Versions {...p} currentDraftId={ownDraftId ?? p.draft.id} />
              </TabsContent>
            </div>
          </Tabs>
        </aside>
      </div>

      <Dialog open={installOpen} onOpenChange={setInstallOpen}>
        <DialogContent title="Install on your website" description="Add this snippet once, before the closing </head> tag. Every popup you publish appears automatically." wide>
          <InstallBody site={p.site} base={base} />
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ---------------------------------------------------------------------------

function Chat({ slug, widgetId, messages, beforeSend, onResult }: { slug: string; widgetId: string; messages: Props["messages"]; beforeSend: () => Promise<boolean>; onResult: (s: WidgetSpec) => void }) {
  const router = useRouter();
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<{ prompt: string; text: string } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, pending?.text]);

  async function send(prompt: string) {
    if (!prompt.trim() || pending) return;
    if (!(await beforeSend())) return;
    setInput("");
    setPending({ prompt, text: "" });
    abort.current = new AbortController();
    const r = await streamAi<{ spec: WidgetSpec; explanation: string; versionNumber: number }>(`/api/w/${slug}/widgets/${widgetId}/ai`, { prompt }, {
      onDelta: (text) => setPending((x) => (x ? { ...x, text } : x)),
      signal: abort.current.signal,
    });
    setPending(null);
    if (!r.ok) {
      if (r.code !== "aborted") toast.error(r.error);
      router.refresh();
      return;
    }
    onResult(r.data.spec);
    router.refresh();
  }

  return (
    <aside className="flex w-[320px] shrink-0 flex-col border-r border-border bg-surface">
      <div className="flex items-center gap-2 border-b border-border px-4 py-3 text-sm font-medium">
        <Sparkles className="size-4 text-accent" /> Design with AI
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {messages.length === 0 && !pending && (
          <div className="text-sm text-text-2">
            <p>Describe what you want to change. Each AI edit is saved as a new draft version — nothing goes live until you publish.</p>
            <div className="mt-4 flex flex-col items-start gap-1.5">
              {SUGGESTIONS.map((s) => (
                <button key={s} type="button" onClick={() => void send(s)} className="rounded-full border border-border px-3 py-1 text-left text-xs text-text-2 hover:bg-surface-2 cursor-pointer">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m) => (
          <Bubble key={m.id} role={m.role} failed={m.failed}>{m.content}</Bubble>
        ))}
        {pending && (
          <>
            <Bubble role="user">{pending.prompt}</Bubble>
            <Bubble role="assistant">
              <span className="flex items-center gap-2 text-text-3"><Loader2 className="size-3.5 animate-spin" /> {pending.text ? "" : "Designing…"}</span>
              {pending.text}
            </Bubble>
          </>
        )}
        <div ref={endRef} />
      </div>
      <form
        className="border-t border-border p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send(input);
        }}
      >
        <div className="relative">
          <Textarea
            rows={3}
            value={input}
            maxLength={4000}
            placeholder="e.g. Add a company field and make the button full width"
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send(input);
              }
            }}
            className="pr-11"
            disabled={Boolean(pending)}
          />
          {pending ? (
            <Button type="button" size="icon" variant="secondary" className="absolute right-2 bottom-2 size-7" onClick={() => abort.current?.abort()} aria-label="Stop">
              <span className="size-2.5 rounded-sm bg-text" />
            </Button>
          ) : (
            <Button type="submit" size="icon" className="absolute right-2 bottom-2 size-7" disabled={!input.trim()} aria-label="Send">
              <ArrowUp />
            </Button>
          )}
        </div>
        <p className="mt-1.5 text-[11px] text-text-3">AI can change design and copy. It can&apos;t change consent language or add scripts.</p>
      </form>
    </aside>
  );
}

function Bubble({ role, failed, children }: { role: "user" | "assistant"; failed?: boolean; children: React.ReactNode }) {
  return (
    <div className={cn("max-w-[92%] rounded-xl px-3 py-2 text-[13px] leading-relaxed whitespace-pre-wrap", role === "user" ? "ml-auto bg-text text-white" : failed ? "bg-danger-soft text-danger" : "bg-surface-2 text-text")}>
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------

function Versions(p: Props & { currentDraftId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  async function run(id: string, fn: () => Promise<{ ok: boolean; error?: string }>, msg: string) {
    setBusy(id);
    const r = await fn();
    setBusy(null);
    if (!r.ok) return toast.error(r.error ?? "Something went wrong.");
    toast.success(msg);
    router.refresh();
  }
  return (
    <ul className="divide-y divide-border">
      {p.versions.map((v) => {
        const live = v.id === p.widget.activeVersionId && p.widget.status === "published";
        const isDraft = v.id === p.currentDraftId;
        return (
          <li key={v.id} className="px-4 py-3">
            <div className="flex items-center gap-2 text-sm">
              <span className="font-medium">v{v.number}</span>
              {live && <Badge tone="success" dot>Live</Badge>}
              {isDraft && <Badge tone="info">Editing</Badge>}
              <span className="ml-auto text-xs text-text-3">{relativeTime(v.createdAt)}</span>
            </div>
            <div className="mt-0.5 line-clamp-2 text-xs text-text-2">
              {SOURCE_LABELS[v.source] ?? v.source}
              {v.summary && v.summary !== "Manual edit" && v.summary !== "Initial version" ? ` · ${v.summary}` : ""}
            </div>
            <div className="mt-2 flex gap-2">
              {!isDraft && (
                <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => run(v.id, () => restoreAction(p.slug, p.widget.id, v.id), `Restored v${v.number} as a new draft.`)}>
                  <RotateCcw /> Edit from here
                </Button>
              )}
              {v.publishedAt && !live && p.canPublish && (
                <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => run(v.id, () => rollbackAction(p.slug, p.widget.id, v.id), `v${v.number} is live again.`)}>
                  Roll back to this
                </Button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function InstallBody({ site, base }: { site: Props["site"]; base: string }) {
  const [copied, setCopied] = useState(false);
  if (!site)
    return (
      <Notice tone="warning" title="Add your website first" action={<Button asChild size="sm"><Link href={`${base}/settings/website`}>Add website</Link></Button>}>
        Popups only appear on websites you&apos;ve added and verified.
      </Notice>
    );
  return (
    <div className="space-y-4">
      <div className="relative">
        <pre className="overflow-x-auto rounded-lg bg-text p-4 pr-12 font-mono text-xs leading-relaxed text-white">{site.snippet}</pre>
        <Button
          size="icon"
          variant="ghost"
          className="absolute top-2 right-2 text-white hover:bg-white/10 hover:text-white"
          aria-label="Copy snippet"
          onClick={async () => {
            await navigator.clipboard.writeText(site.snippet);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? <Check /> : <Copy />}
        </Button>
      </div>
      {site.verified ? (
        <Notice tone="success">Installed and verified on {site.domain}.</Notice>
      ) : (
        <Notice tone="warning" title={`${site.domain} isn't verified yet`} action={<Button asChild size="sm" variant="secondary"><Link href={`${base}/settings/website`}>Verify</Link></Button>}>
          Popups won&apos;t show until Signal confirms the snippet (or a DNS record) is on your site.
        </Notice>
      )}
      <p className="text-xs text-text-3">The script is ~4 KB gzipped, loads asynchronously and renders inside a Shadow DOM so it can&apos;t clash with your site&apos;s styles. It stores only first-party frequency data on your domain.</p>
    </div>
  );
}

function PageSlug({ slug, widgetId, initial }: { slug: string; widgetId: string; initial: string }) {
  const [value, setValue] = useState(initial);
  const router = useRouter();
  return (
    <section className="space-y-2 border-t border-border px-4 py-4">
      <h3 className="text-xs font-semibold tracking-wide text-text-3 uppercase">Page address</h3>
      <div className="flex gap-2">
        <Input value={value} onChange={(e) => setValue(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"))} maxLength={60} aria-label="Page slug" />
        <Button
          variant="secondary"
          disabled={value === initial || !value}
          onClick={async () => {
            const r = await updateMetaAction(slug, widgetId, { pageSlug: value });
            if (!r.ok) return toast.error(r.error);
            setValue(r.data.pageSlug ?? value);
            toast.success("Address updated.");
            router.refresh();
          }}
        >
          Save
        </Button>
      </div>
      <p className="text-xs text-text-3">/p/{slug}/{value || "…"}</p>
    </section>
  );
}
