"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, Info, Loader2, Send, Sparkles, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Checkbox, Field, Hint, Input, Select, Textarea } from "@/components/ui/form";
import { Notice } from "@/components/ui/misc";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { analyzeSms } from "@/lib/sms/segments";
import { extractUrls, renderTemplate, validateTemplate, withComplianceFooter } from "@/lib/sms/compose";
import { formatMoneyMicros, formatNumber } from "@/lib/format";
import { cn } from "@/lib/cn";
import type { CampaignEstimate, ReviewFlag } from "@/lib/campaigns/service";
import { estimateAction, saveCampaignAction, scheduleAction, sendTestAction, writeSmsAction } from "@/server/actions/campaigns";
import type { ComposerContext } from "./data";

interface Issue {
  id: string;
  name: string;
  body: string;
  newsletterId: string;
  segmentId: string | null;
  linkTracking: boolean;
  utmCampaign: string;
}

const MERGE = [
  ["first_name", "First name"],
  ["company", "Company"],
  ["newsletter_name", "Newsletter"],
] as const;

const SAMPLE = { first_name: "Alex", last_name: "Rivera", company: "Acme", job_title: "VP Marketing", link: "https://example.com" };

export function Composer({ slug, context, issue }: { slug: string; context: ComposerContext; issue: Issue | null }) {
  const router = useRouter();
  const base = `/app/${slug}`;
  const [id, setId] = useState(issue?.id ?? null);
  const [name, setName] = useState(issue?.name ?? "");
  const [body, setBody] = useState(issue?.body ?? "");
  const [newsletterId, setNewsletterId] = useState(issue?.newsletterId ?? context.newsletters[0]?.id ?? "");
  const [segmentId, setSegmentId] = useState(issue?.segmentId ?? "");
  const [linkTracking, setLinkTracking] = useState(issue?.linkTracking ?? true);
  const [utmCampaign, setUtmCampaign] = useState(issue?.utmCampaign ?? "");
  const [saving, setSaving] = useState(false);
  const [savedSnapshot, setSavedSnapshot] = useState(issue ? JSON.stringify([issue.name, issue.body, issue.newsletterId, issue.segmentId ?? "", issue.linkTracking, issue.utmCampaign]) : "");
  const textRef = useRef<HTMLTextAreaElement>(null);

  const snapshot = JSON.stringify([name, body, newsletterId, segmentId, linkTracking, utmCampaign]);
  const dirty = snapshot !== savedSnapshot;
  const newsletter = context.newsletters.find((n) => n.id === newsletterId);

  const preview = useMemo(() => {
    let text = renderTemplate(body, { ...SAMPLE, newsletter_name: newsletter?.name, company_name: context.workspaceName });
    // Tracked links are replaced with a short redirect of fixed length; estimate with a placeholder.
    if (linkTracking) for (const u of extractUrls(text)) text = text.split(u).join("https://sgnl.example/r/xxxxxxxxxxxxxx");
    return withComplianceFooter(text, { senderName: context.workspaceName, includeOptOut: true });
  }, [body, newsletter?.name, context.workspaceName, linkTracking]);
  const info = useMemo(() => analyzeSms(preview), [preview]);
  const mergeIssues = useMemo(() => validateTemplate(body), [body]);

  async function save(): Promise<string | null> {
    if (!name.trim()) {
      toast.error("Give this issue a name.");
      return null;
    }
    if (!dirty && id) return id;
    setSaving(true);
    const r = await saveCampaignAction(slug, id, {
      name,
      type: "newsletter_issue",
      messageBody: body,
      audience: { newsletterId, segmentId: segmentId || null },
      linkTracking,
      utm: { source: "sms", medium: "sms", campaign: utmCampaign || undefined },
    });
    setSaving(false);
    if (!r.ok) {
      toast.error(r.error);
      return null;
    }
    setSavedSnapshot(snapshot);
    if (!id) {
      setId(r.data.id);
      router.replace(`${base}/issues/${r.data.id}`);
    }
    return r.data.id;
  }

  function insert(token: string) {
    const el = textRef.current;
    const start = el?.selectionStart ?? body.length;
    const end = el?.selectionEnd ?? body.length;
    const next = body.slice(0, start) + token + body.slice(end);
    setBody(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + token.length, start + token.length);
    });
  }

  return (
    <>
      <div className="mb-6 flex items-center gap-3">
        <Button asChild variant="ghost" size="icon" aria-label="Back to issues">
          <Link href={`${base}/issues`}><ArrowLeft /></Link>
        </Button>
        <h1 className="text-xl font-semibold tracking-tight">{issue ? "Edit issue" : "New issue"}</h1>
        <span className="text-xs text-text-3">{saving ? "Saving…" : dirty ? "Unsaved" : id ? "Draft saved" : ""}</span>
        <div className="ml-auto flex gap-2">
          <Button variant="secondary" disabled={saving || (!dirty && Boolean(id))} onClick={() => void save()}>Save draft</Button>
          <ReviewAndSend slug={slug} context={context} save={save} blocked={mergeIssues.length > 0 || !body.trim()} />
        </div>
      </div>

      {context.sendingPaused && <Notice tone="danger" className="mb-4" title="Sending is paused for this workspace">Contact support to resume. You can still write drafts.</Notice>}
      {!context.sender ? (
        <Notice tone="warning" className="mb-4" title="No SMS sender connected" action={<Button asChild size="sm" variant="secondary"><Link href={`${base}/settings/sms`}>Set up SMS</Link></Button>}>
          You can write and save drafts now. Sending needs a registered sender.
        </Notice>
      ) : !context.sender.eligible ? (
        <Notice tone="warning" className="mb-4" title="Your sender isn't approved for live sending yet" action={<Button asChild size="sm" variant="secondary"><Link href={`${base}/settings/sms`}>Check status</Link></Button>}>
          {context.sender.testOnly ? "You can send tests to verified team phones." : "Drafts are saved; sending unlocks after approval."}
        </Notice>
      ) : context.sender.mock ? (
        <Notice tone="info" className="mb-4">Demo sender: messages are simulated and never reach real phones.</Notice>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <Card>
            <CardBody className="space-y-4">
              <Field label="Internal name" hint="Only your team sees this.">
                <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Issue #12 — Q3 pipeline benchmarks" />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Newsletter">
                  <Select value={newsletterId} onChange={(e) => setNewsletterId(e.target.value)}>
                    {context.newsletters.map((n) => (
                      <option key={n.id} value={n.id}>{n.name} ({formatNumber(n.subscribed)})</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Send to">
                  <Select value={segmentId} onChange={(e) => setSegmentId(e.target.value)}>
                    <option value="">All confirmed subscribers</option>
                    {context.segments.map((s) => (
                      <option key={s.id} value={s.id}>Segment: {s.name}</option>
                    ))}
                  </Select>
                </Field>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Message" action={<AiWriter slug={slug} draft={body} onPick={setBody} context={`Newsletter: ${newsletter?.name ?? ""}`} />} />
            <CardBody className="space-y-3">
              <Textarea ref={textRef} rows={7} value={body} onChange={(e) => setBody(e.target.value)} maxLength={1600} placeholder={`Hi {{first_name|there}} — this week's issue: …\n\nRead more: https://yourdomain.com/issue-12`} className="font-[inherit] text-[15px] leading-relaxed" />
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-text-3">Insert:</span>
                {MERGE.map(([k, l]) => (
                  <button key={k} type="button" onClick={() => insert(k === "first_name" ? "{{first_name|there}}" : `{{${k}}}`)} className="rounded-md border border-border px-2 py-0.5 text-xs hover:bg-surface-2 cursor-pointer">{l}</button>
                ))}
                <span className={cn("ml-auto text-xs tabular-nums", info.segments > 3 ? "text-warning" : "text-text-2")}>
                  {info.characters} chars · {info.segments} segment{info.segments === 1 ? "" : "s"} · {info.encoding}
                </span>
              </div>
              {mergeIssues.map((m, i) => (
                <p key={i} className="flex items-center gap-1.5 text-xs text-danger"><XCircle className="size-3.5" />{m.message}</p>
              ))}
              {info.encoding === "UCS-2" && (
                <p className="flex items-center gap-1.5 text-xs text-warning">
                  <AlertTriangle className="size-3.5" />
                  {info.unicodeCharacters.join(" ")} switch the message to Unicode (70 chars/segment).
                  {info.segmentsIfReplaced !== null && info.segmentsIfReplaced < info.segments && <> Replacing smart quotes/dashes saves {info.segments - info.segmentsIfReplaced} segment(s).</>}
                </p>
              )}
              <Hint>Your newsletter name is added at the start and “Reply STOP to opt out.” at the end automatically; both count toward length.</Hint>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Links" />
            <CardBody className="space-y-3">
              <Checkbox checked={linkTracking} onChange={(e) => setLinkTracking(e.target.checked)} label="Track link clicks (links are replaced with a short redirect through Signal)" />
              <Field label="utm_campaign" hint="Added to your links along with utm_source=sms. Existing UTM parameters are kept.">
                <Input value={utmCampaign} onChange={(e) => setUtmCampaign(e.target.value)} placeholder="issue-12" maxLength={100} />
              </Field>
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          <PhonePreview text={body.trim() ? preview : ""} sender={context.sender?.phone ?? null} />
          {context.sender?.testOnly && <TestSend slug={slug} body={body} phones={context.testPhones} />}
        </div>
      </div>
    </>
  );
}

function PhonePreview({ text, sender }: { text: string; sender: string | null }) {
  return (
    <div className="sticky top-6 mx-auto w-[300px] rounded-[2.2rem] border-[10px] border-text bg-text shadow-xl">
      <div className="overflow-hidden rounded-[1.6rem] bg-white">
        <div className="border-b border-border bg-surface-2 py-3 text-center text-xs text-text-2">{sender ?? "Your number"}</div>
        <div className="min-h-[360px] p-3">
          {text ? (
            <div className="max-w-[88%] rounded-2xl rounded-bl-md bg-[#e9e9eb] px-3 py-2 text-[14px] leading-snug whitespace-pre-wrap text-black">{text}</div>
          ) : (
            <div className="pt-24 text-center text-xs text-text-3">Your message appears here as subscribers will see it.</div>
          )}
          <div className="mt-1 pl-1 text-[10px] text-text-3">Preview with sample data (Alex at Acme)</div>
        </div>
      </div>
    </div>
  );
}

function AiWriter({ slug, draft, onPick, context }: { slug: string; draft: string; onPick: (v: string) => void; context: string }) {
  const [open, setOpen] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [variants, setVariants] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}><Sparkles className="text-accent" /> Write with AI</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Write with AI" description="Suggestions only — nothing is sent until you review and schedule." wide>
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              const r = await writeSmsAction(slug, { instruction, draft: draft || undefined, context });
              setBusy(false);
              if (!r.ok) return toast.error(r.error);
              setVariants(r.data.variants);
              if (!r.data.variants.length) toast.error("No usable suggestions. Try rephrasing.");
            }}
          >
            <Textarea rows={3} value={instruction} onChange={(e) => setInstruction(e.target.value)} maxLength={1000} placeholder={draft ? "Make it shorter and lead with the key number" : "Announce issue 12: our Q3 pipeline benchmark is out, link to https://…"} />
            <div className="flex justify-end">
              <Button type="submit" variant="accent" disabled={busy || !instruction.trim()}>{busy ? <Loader2 className="animate-spin" /> : <Sparkles />} {draft ? "Rewrite" : "Draft"}</Button>
            </div>
          </form>
          {variants.length > 0 && (
            <div className="mt-4 space-y-2">
              {variants.map((v, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => {
                    onPick(v);
                    setOpen(false);
                  }}
                  className="block w-full rounded-lg border border-border p-3 text-left text-sm whitespace-pre-wrap hover:border-border-strong hover:bg-surface-2 cursor-pointer"
                >
                  {v}
                  <span className="mt-1 block text-xs text-text-3">{analyzeSms(v).segments} segment(s) before footer · click to use</span>
                </button>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function TestSend({ slug, body, phones }: { slug: string; body: string; phones: string[] }) {
  const [busy, setBusy] = useState(false);
  return (
    <Card>
      <CardHeader title="Send a test" description="Goes only to your team's verified phones, prefixed with [TEST]." />
      <CardBody>
        {phones.length === 0 ? (
          <Hint>Add and verify a test phone in Settings → SMS first.</Hint>
        ) : (
          <div className="space-y-2">
            <div className="text-xs text-text-2">{phones.join(", ")}</div>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy || !body.trim()}
              onClick={async () => {
                setBusy(true);
                const r = await sendTestAction(slug, body, phones);
                setBusy(false);
                if (!r.ok) return toast.error(r.error);
                toast.success(`Test sent to ${r.data.sent} phone${r.data.sent === 1 ? "" : "s"}.`);
              }}
            >
              <Send /> Send test
            </Button>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

function ReviewAndSend({ slug, context, save, blocked }: { slug: string; context: ComposerContext; save: () => Promise<string | null>; blocked: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<{ id: string; estimate: CampaignEstimate; flags: ReviewFlag[] } | null>(null);
  const [when, setWhen] = useState<"now" | "later">("now");
  const [at, setAt] = useState("");
  const [confirm, setConfirm] = useState("");
  const [sending, setSending] = useState(false);

  async function review() {
    setLoading(true);
    const id = await save();
    if (!id) return setLoading(false);
    const r = await estimateAction(slug, id);
    setLoading(false);
    if (!r.ok) return toast.error(r.error);
    setData({ id, ...r.data });
    setConfirm("");
    setOpen(true);
  }

  const b = data?.estimate.breakdown;
  const blocking = data?.flags.some((f) => f.severity === "blocking") ?? false;
  const canSchedule = Boolean(data && b && b.eligible > 0 && !blocking && context.canSend && context.sender?.eligible && !context.sendingPaused && Number(confirm) === b.eligible && (when === "now" || at));

  return (
    <>
      <Button variant="accent" disabled={loading || blocked} onClick={review}>
        {loading ? <Loader2 className="animate-spin" /> : null} Review & send
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Review before sending" wide>
          {data && b && (
            <div className="space-y-5">
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="rounded-lg bg-surface-2 p-3">
                  <div className="text-2xl font-semibold tabular-nums">{formatNumber(b.eligible)}</div>
                  <div className="text-xs text-text-2">will receive it</div>
                </div>
                <div className="rounded-lg bg-surface-2 p-3">
                  <div className="text-2xl font-semibold tabular-nums">{data.estimate.segmentsPerMessage}</div>
                  <div className="text-xs text-text-2">segment{data.estimate.segmentsPerMessage === 1 ? "" : "s"} each ({data.estimate.encoding})</div>
                </div>
                <div className="rounded-lg bg-surface-2 p-3">
                  <div className="text-2xl font-semibold tabular-nums">{formatMoneyMicros(data.estimate.estimatedCostMicros)}</div>
                  <div className="text-xs text-text-2">est. carrier cost</div>
                </div>
              </div>
              <div className="text-xs text-text-2">
                {formatNumber(b.matched)} matched · excluded: {formatNumber(b.unconfirmed)} unconfirmed, {formatNumber(b.unsubscribed)} unsubscribed, {formatNumber(b.suppressed)} suppressed (STOP), {formatNumber(b.other)} other (no US mobile)
              </div>
              {data.flags.length > 0 && (
                <ul className="space-y-1.5">
                  {data.flags.map((f, i) => (
                    <li key={i} className={cn("flex gap-2 text-sm", f.severity === "blocking" ? "text-danger" : f.severity === "warning" ? "text-warning" : "text-text-2")}>
                      {f.severity === "blocking" ? <XCircle className="mt-0.5 size-4 shrink-0" /> : f.severity === "warning" ? <AlertTriangle className="mt-0.5 size-4 shrink-0" /> : <Info className="mt-0.5 size-4 shrink-0" />}
                      {f.message}
                    </li>
                  ))}
                </ul>
              )}
              <div>
                <div className="mb-1 text-xs font-medium text-text-2">Exactly what subscribers see (sample)</div>
                <div className="rounded-lg border border-border p-3 text-sm whitespace-pre-wrap">{data.estimate.sampleMessage}</div>
              </div>
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-sm">
                  <input type="radio" checked={when === "now"} onChange={() => setWhen("now")} /> Send now
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="radio" checked={when === "later"} onChange={() => setWhen("later")} /> Schedule for
                  <Input type="datetime-local" value={at} onChange={(e) => { setAt(e.target.value); setWhen("later"); }} className="h-8 w-auto" />
                </label>
                <Hint>Messages are held outside each subscriber&apos;s allowed hours (default 8am–8pm their time) and delivered when the window opens.</Hint>
              </div>
              {!context.canSend ? (
                <Notice tone="warning">You don&apos;t have permission to send. Ask a workspace admin.</Notice>
              ) : !context.sender?.eligible ? (
                <Notice tone="warning">Your SMS sender isn&apos;t approved for live sending yet.</Notice>
              ) : (
                <Field label={`Type ${b.eligible} to confirm the recipient count`}>
                  <Input inputMode="numeric" value={confirm} onChange={(e) => setConfirm(e.target.value.replace(/\D/g, ""))} placeholder={String(b.eligible)} />
                </Field>
              )}
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setOpen(false)}>Keep editing</Button>
                <Button
                  variant="accent"
                  disabled={!canSchedule || sending}
                  onClick={async () => {
                    setSending(true);
                    const r = await scheduleAction(slug, data.id, when === "later" && at ? new Date(at).toISOString() : null, Number(confirm));
                    setSending(false);
                    if (!r.ok) return toast.error(r.error);
                    toast.success(when === "now" ? "Sending now." : "Scheduled.");
                    setOpen(false);
                    router.refresh();
                  }}
                >
                  {sending ? <Loader2 className="animate-spin" /> : <Send />}
                  {when === "now" ? `Send to ${formatNumber(b.eligible)}` : "Schedule"}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
