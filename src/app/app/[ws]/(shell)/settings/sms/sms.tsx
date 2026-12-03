"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Field, Hint, Input } from "@/components/ui/form";
import { Notice } from "@/components/ui/misc";
import { confirmTestPhoneAction, connectMockSenderAction, connectTwilioAction, refreshSenderAction, removeTestPhoneAction, startTestPhoneAction } from "@/server/actions/settings";

interface Sender {
  id: string;
  provider: "twilio" | "mock";
  phone: string | null;
  messagingServiceId: string | null;
  accountSid: string | null;
  businessName: string | null;
  registration: string;
  registrationLabel: string;
  next: string;
  sending: string;
  notes: string | null;
  eligible: boolean;
}

const SENDING: Record<string, string> = { disabled: "Not enabled", test_only: "Test phones only", enabled: "Live" };

export function SmsSettings(p: { slug: string; workspaceName: string; canManage: boolean; mockMode: boolean; liveEnabled: boolean; webhookBase: string; sender: Sender | null; testPhones: { phone: string; verified: boolean }[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const s = p.sender;
  return (
    <div className="max-w-3xl space-y-6">
      {s && (
        <Card>
          <CardHeader
            title={s.provider === "mock" ? "Demo sender" : "Twilio (bring your own account)"}
            action={
              s.provider === "twilio" && p.canManage ? (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy !== null}
                  onClick={async () => {
                    setBusy("refresh");
                    const r = await refreshSenderAction(p.slug, s.id);
                    setBusy(null);
                    if (!r.ok) return toast.error(r.error);
                    router.refresh();
                  }}
                >
                  {busy === "refresh" ? <Loader2 className="animate-spin" /> : <RefreshCw />} Re-check
                </Button>
              ) : undefined
            }
          />
          <CardBody className="space-y-3 text-sm">
            <div className="grid gap-2 sm:grid-cols-2">
              <Row k="Registration"><StatusBadge status={s.registration} label={s.registrationLabel} /></Row>
              <Row k="Sending"><Badge tone={s.sending === "enabled" ? "success" : s.sending === "test_only" ? "info" : "neutral"}>{SENDING[s.sending]}</Badge></Row>
              <Row k="Number">{s.phone ?? "—"}</Row>
              {s.messagingServiceId && <Row k="Messaging service"><span className="font-mono text-xs">{s.messagingServiceId}</span></Row>}
            </div>
            {s.registration !== "approved" && <Notice tone="info" title="Next step">{s.next}</Notice>}
            {s.notes && <p className="text-text-2">{s.notes}</p>}
            {s.provider === "mock" && <Notice tone="info">Messages from the demo sender are simulated. Nothing is delivered to real phones and nothing is billed.</Notice>}
            {s.provider === "twilio" && !p.liveEnabled && <Notice tone="warning">Live SMS is disabled on this Signal deployment. Sends stay blocked until an operator enables it.</Notice>}
            {s.provider === "twilio" && (
              <details className="text-text-2">
                <summary className="cursor-pointer">Webhook URLs for your Messaging Service</summary>
                <div className="mt-2 space-y-1 font-mono text-xs">
                  <div>Incoming messages: {p.webhookBase}/api/webhooks/twilio/inbound</div>
                  <div>Status callback: {p.webhookBase}/api/webhooks/twilio/status</div>
                </div>
              </details>
            )}
          </CardBody>
        </Card>
      )}

      {p.canManage && (!s || s.provider === "twilio") && <TwilioForm slug={p.slug} workspaceName={p.workspaceName} existing={s} />}

      {p.canManage && p.mockMode && !s && (
        <Card>
          <CardHeader title="Just exploring?" description="Use a demo sender to try the full flow — signups, confirmations, issues and reports — without a Twilio account." />
          <CardBody>
            <Button
              variant="secondary"
              disabled={busy !== null}
              onClick={async () => {
                setBusy("mock");
                const r = await connectMockSenderAction(p.slug);
                setBusy(null);
                if (!r.ok) return toast.error(r.error);
                toast.success("Demo sender connected.");
                router.refresh();
              }}
            >
              Use demo sender
            </Button>
          </CardBody>
        </Card>
      )}

      {s && <TestPhones slug={p.slug} phones={p.testPhones} />}
    </div>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md bg-surface-2 px-3 py-2">
      <span className="text-text-2">{k}</span>
      <span>{children}</span>
    </div>
  );
}

function TwilioForm({ slug, workspaceName, existing }: { slug: string; workspaceName: string; existing: Sender | null }) {
  const router = useRouter();
  const [v, setV] = useState({ accountSid: existing?.accountSid ?? "", authToken: "", messagingServiceSid: existing?.messagingServiceId ?? "", businessName: existing?.businessName ?? workspaceName });
  const [busy, setBusy] = useState(false);
  return (
    <Card>
      <CardHeader
        title={existing ? "Update Twilio connection" : "Connect Twilio"}
        description={<>Beta. Use your own Twilio account with an A2P 10DLC–registered Messaging Service. Signal reads your registration status; it never registers or buys numbers for you. <span className="font-medium">Twilio bills you directly for messages.</span></>}
      />
      <CardBody>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const r = await connectTwilioAction(slug, v);
            setBusy(false);
            if (!r.ok) return toast.error(r.error);
            setV({ ...v, authToken: "" });
            toast.success(`Connected. Registration status: ${r.data.registration.replace(/_/g, " ")}.`);
            router.refresh();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Account SID"><Input value={v.accountSid} onChange={(e) => setV({ ...v, accountSid: e.target.value.trim() })} placeholder="AC…" required autoComplete="off" /></Field>
            <Field label="Auth token" hint="Encrypted at rest; never shown again."><Input type="password" value={v.authToken} onChange={(e) => setV({ ...v, authToken: e.target.value.trim() })} required autoComplete="off" /></Field>
          </div>
          <Field label="Messaging Service SID" hint="Twilio Console → Messaging → Services. It must contain your registered number(s).">
            <Input value={v.messagingServiceSid} onChange={(e) => setV({ ...v, messagingServiceSid: e.target.value.trim() })} placeholder="MG…" required autoComplete="off" />
          </Field>
          <Field label="Business name (as registered)"><Input value={v.businessName} onChange={(e) => setV({ ...v, businessName: e.target.value })} required maxLength={120} /></Field>
          <Hint>Live sending is enabled after a short platform review once your campaign shows as approved. Until then you can send to verified test phones.</Hint>
          <Button type="submit" disabled={busy}>{busy && <Loader2 className="animate-spin" />} {existing ? "Update" : "Connect"}</Button>
        </form>
      </CardBody>
    </Card>
  );
}

function TestPhones({ slug, phones }: { slug: string; phones: { phone: string; verified: boolean }[] }) {
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Card>
      <CardHeader title="Test phones" description="Team members' own phones for test sends. Each number must be verified with a code." />
      <CardBody className="space-y-4">
        {phones.length > 0 && (
          <ul className="space-y-2">
            {phones.map((t) => (
              <li key={t.phone} className="flex items-center gap-3 text-sm">
                <span className="font-mono">{t.phone}</span>
                {t.verified ? <Badge tone="success">Verified</Badge> : <Badge tone="warning">Unverified</Badge>}
                {!t.verified && <Button size="sm" variant="ghost" onClick={() => { setPending(t.phone); setCode(""); }}>Enter code</Button>}
                <Button
                  size="icon"
                  variant="ghost"
                  className="ml-auto"
                  aria-label={`Remove ${t.phone}`}
                  onClick={async () => {
                    const r = await removeTestPhoneAction(slug, t.phone);
                    if (!r.ok) return toast.error(r.error);
                    router.refresh();
                  }}
                >
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        )}
        {pending ? (
          <form
            className="flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              const r = await confirmTestPhoneAction(slug, pending, code);
              setBusy(false);
              if (!r.ok) return toast.error(r.error);
              toast.success("Verified.");
              setPending(null);
              router.refresh();
            }}
          >
            <Input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder={`Code sent to ${pending}`} inputMode="numeric" required />
            <Button type="submit" disabled={busy || code.length !== 6}>Verify</Button>
          </form>
        ) : (
          <form
            className="flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              const r = await startTestPhoneAction(slug, phone);
              setBusy(false);
              if (!r.ok) return toast.error(r.error);
              setPending(phone);
              setPhone("");
              if (r.data.mockCode) {
                setCode(r.data.mockCode);
                toast.info(`Demo sender: your code is ${r.data.mockCode}`);
              } else toast.success("Code sent.");
              router.refresh();
            }}
          >
            <Input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(555) 555-0123" required />
            <Button type="submit" variant="secondary" disabled={busy}>Send code</Button>
          </form>
        )}
      </CardBody>
    </Card>
  );
}
