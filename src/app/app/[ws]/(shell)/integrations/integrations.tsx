"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Checkbox, Field, Hint, Input } from "@/components/ui/form";
import { Notice } from "@/components/ui/misc";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { relativeTime } from "@/lib/format";
import { connectHubSpotAction, connectMockCrmAction, createWebhookAction, deleteWebhookAction, disconnectAction, resyncAction } from "@/server/actions/integrations";

interface Integration { id: string; provider: string; status: string; account: string | null; lastSyncedAt: string | null; lastError: string | null; synced: number; failed: number; review: number }
interface Endpoint { id: string; url: string; description: string | null; events: string[]; status: string; secret_prefix: string; failed_24h: number }

const NAMES: Record<string, string> = { hubspot: "HubSpot", mock_crm: "Demo CRM" };

export function Integrations(p: { slug: string; canManage: boolean; mockMode: boolean; catalog: { provider: string; name: string; status: string; description: string }[]; events: string[]; integrations: Integration[]; endpoints: Endpoint[] }) {
  const router = useRouter();
  const connected = p.integrations.filter((i) => i.status !== "disconnected");
  const hasHubspot = connected.some((i) => i.provider === "hubspot");
  return (
    <div className="max-w-4xl space-y-8">
      {connected.length > 0 && (
        <section className="space-y-3">
          {connected.map((i) => (
            <Card key={i.id}>
              <CardHeader
                title={NAMES[i.provider] ?? i.provider}
                description={[i.account, i.lastSyncedAt ? `last synced ${relativeTime(i.lastSyncedAt)}` : "not synced yet"].filter(Boolean).join(" · ")}
                action={<StatusBadge status={i.status} />}
              />
              <CardBody className="space-y-3">
                <div className="flex flex-wrap gap-4 text-sm">
                  <span>{i.synced} synced</span>
                  {i.failed > 0 && <span className="text-danger">{i.failed} failed</span>}
                  {i.review > 0 && <span className="text-warning">{i.review} need review (no email, so no safe match)</span>}
                </div>
                {i.lastError && <Notice tone="danger">{i.lastError}</Notice>}
                {p.canManage && (
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" onClick={async () => { const r = await resyncAction(p.slug, i.id); if (!r.ok) return toast.error(r.error); toast.success(`Queued ${r.data.queued} contacts.`); router.refresh(); }}>Re-sync all</Button>
                    <Button size="sm" variant="ghost" onClick={async () => { if (!confirm("Disconnect? Syncing stops and the stored credentials are deleted.")) return; const r = await disconnectAction(p.slug, i.id); if (!r.ok) return toast.error(r.error); router.refresh(); }}>Disconnect</Button>
                  </div>
                )}
              </CardBody>
            </Card>
          ))}
        </section>
      )}

      <section>
        <h2 className="mb-3 text-sm font-semibold">CRM</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {p.catalog.filter((c) => c.provider !== "webhook").map((c) => (
            <Card key={c.provider}>
              <CardBody>
                <div className="flex items-center gap-2 font-medium">
                  {c.name}
                  {c.status === "coming_soon" && <Badge>Coming soon</Badge>}
                </div>
                <p className="mt-1 text-sm text-text-2">{c.description}</p>
                {c.provider === "hubspot" && !hasHubspot && p.canManage && <HubSpotConnect slug={p.slug} />}
              </CardBody>
            </Card>
          ))}
          {p.mockMode && p.canManage && !connected.some((i) => i.provider === "mock_crm") && (
            <Card>
              <CardBody>
                <div className="font-medium">Demo CRM</div>
                <p className="mt-1 text-sm text-text-2">A simulated CRM for trying sync without real credentials. Only available in demo mode.</p>
                <Button size="sm" variant="secondary" className="mt-3" onClick={async () => { const r = await connectMockCrmAction(p.slug); if (!r.ok) return toast.error(r.error); router.refresh(); }}>Connect demo CRM</Button>
              </CardBody>
            </Card>
          )}
        </div>
      </section>

      <Webhooks slug={p.slug} canManage={p.canManage} events={p.events} endpoints={p.endpoints} />
    </div>
  );
}

function HubSpotConnect({ slug }: { slug: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Button size="sm" className="mt-3" onClick={() => setOpen(true)}>Connect</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Connect HubSpot" description="Use a private app access token from your HubSpot account.">
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              const r = await connectHubSpotAction(slug, token);
              setBusy(false);
              if (!r.ok) return toast.error(r.error);
              setToken("");
              setOpen(false);
              toast.success("HubSpot connected. New subscribers will sync automatically.");
              router.refresh();
            }}
          >
            <ol className="list-inside list-decimal space-y-1 text-sm text-text-2">
              <li>In HubSpot: Settings → Integrations → Private Apps → Create.</li>
              <li>Scopes: <code>crm.objects.contacts.read</code>, <code>crm.objects.contacts.write</code>, <code>crm.schemas.contacts.read</code>, <code>crm.schemas.contacts.write</code>.</li>
              <li>Copy the access token and paste it here.</li>
            </ol>
            <Field label="Access token"><Input type="password" value={token} onChange={(e) => setToken(e.target.value.trim())} placeholder="pat-…" required autoComplete="off" /></Field>
            <Hint>Signal creates a “Signal” property group with subscription status, source and consent date. It matches contacts by email and never blanks existing values. The token is encrypted and never shown again.</Hint>
            <Button type="submit" className="w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />} Connect</Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Webhooks({ slug, canManage, events, endpoints }: { slug: string; canManage: boolean; events: string[]; endpoints: Endpoint[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [selected, setSelected] = useState<string[]>(["subscriber.sms_subscribed", "subscriber.sms_unsubscribed"]);
  const [secret, setSecret] = useState<string | null>(null);
  return (
    <section>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold">Webhooks</h2>
        {canManage && <Button size="sm" variant="secondary" onClick={() => { setOpen(true); setSecret(null); }}><Plus /> Add endpoint</Button>}
      </div>
      {endpoints.length === 0 ? (
        <p className="text-sm text-text-2">Send signed JSON events to Zapier, Make or your own backend. Each request carries an <code>x-signal-signature</code> header (HMAC-SHA256).</p>
      ) : (
        <div className="space-y-2">
          {endpoints.map((e) => (
            <Card key={e.id}>
              <CardBody className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-mono text-sm">{e.url}</div>
                  <div className="mt-1 text-xs text-text-2">{e.events.join(", ")} · secret {e.secret_prefix}…</div>
                  {e.failed_24h > 0 && <div className="mt-1 text-xs text-danger">{e.failed_24h} failed deliveries in the last 24h</div>}
                </div>
                <StatusBadge status={e.status} />
                {canManage && <Button size="sm" variant="ghost" onClick={async () => { if (!confirm("Delete this endpoint?")) return; const r = await deleteWebhookAction(slug, e.id); if (!r.ok) return toast.error(r.error); router.refresh(); }}>Delete</Button>}
              </CardBody>
            </Card>
          ))}
        </div>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Add webhook endpoint" wide>
          {secret ? (
            <div className="space-y-4">
              <Notice tone="success" title="Endpoint created">Copy the signing secret now — it won&apos;t be shown again.</Notice>
              <div className="rounded-lg bg-text p-3 font-mono text-xs break-all text-white">{secret}</div>
              <Button className="w-full" onClick={() => setOpen(false)}>Done</Button>
            </div>
          ) : (
            <form
              className="space-y-4"
              onSubmit={async (e) => {
                e.preventDefault();
                const r = await createWebhookAction(slug, { url, events: selected });
                if (!r.ok) return toast.error(r.error);
                setSecret(r.data.secret);
                setUrl("");
                router.refresh();
              }}
            >
              <Field label="HTTPS URL"><Input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://hooks.zapier.com/…" required /></Field>
              <div className="grid gap-2 sm:grid-cols-2">
                {events.map((ev) => (
                  <Checkbox key={ev} checked={selected.includes(ev)} onChange={(e) => setSelected(e.target.checked ? [...selected, ev] : selected.filter((x) => x !== ev))} label={<code className="text-xs">{ev}</code>} />
                ))}
              </div>
              <Hint>Payloads include contact fields and consent status, never message bodies. Failed deliveries are retried with backoff.</Hint>
              <Button type="submit" className="w-full" disabled={selected.length === 0}>Create endpoint</Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
