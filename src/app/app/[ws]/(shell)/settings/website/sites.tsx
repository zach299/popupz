"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Check, Copy, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { Hint, Input } from "@/components/ui/form";
import { Notice } from "@/components/ui/misc";
import { relativeTime } from "@/lib/format";
import { addSiteAction, verifySiteAction } from "@/server/actions/settings";

interface Site {
  id: string;
  domain: string;
  status: string;
  snippet: string;
  dns: { type: string; host: string; value: string };
  lastSeenAt: string | null;
  lastSeenUrl: string | null;
}

function CopyBlock({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative">
      <pre className="overflow-x-auto rounded-lg bg-text p-4 pr-12 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all text-white">{text}</pre>
      <Button
        size="icon"
        variant="ghost"
        aria-label={`Copy ${label}`}
        className="absolute top-2 right-2 text-white hover:bg-white/10 hover:text-white"
        onClick={async () => {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? <Check /> : <Copy />}
      </Button>
    </div>
  );
}

export function Sites({ slug, sites, disabled }: { slug: string; sites: Site[]; disabled: boolean }) {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  async function verify(id: string, method: "snippet" | "dns") {
    setBusy(id + method);
    const r = await verifySiteAction(slug, id, method);
    setBusy(null);
    if (!r.ok) return toast.error(r.error);
    if (r.data.verified) toast.success(r.data.message);
    else toast.error(r.data.message);
    router.refresh();
  }

  return (
    <div className="max-w-3xl space-y-6">
      {sites.map((s) => (
        <Card key={s.id}>
          <CardHeader title={s.domain} action={<StatusBadge status={s.status} />} description={s.lastSeenAt ? `Snippet last seen ${relativeTime(s.lastSeenAt)}${s.lastSeenUrl ? ` on ${s.lastSeenUrl}` : ""}` : "Snippet not seen yet"} />
          <CardBody className="space-y-5">
            <div>
              <div className="mb-2 text-sm font-medium">1. Add this snippet before the closing &lt;/head&gt; tag on every page</div>
              <CopyBlock text={s.snippet} label="snippet" />
              <Hint className="mt-2">Works with any site builder that lets you add custom code (Webflow, WordPress, Framer, HubSpot CMS, Next.js…). About 4 KB gzipped and loads asynchronously.</Hint>
            </div>
            {s.status !== "verified" && (
              <div>
                <div className="mb-2 text-sm font-medium">2. Verify</div>
                <div className="flex flex-wrap gap-2">
                  <Button disabled={disabled || busy !== null} onClick={() => verify(s.id, "snippet")}>
                    {busy === s.id + "snippet" && <Loader2 className="animate-spin" />} Check for snippet
                  </Button>
                  <details className="w-full">
                    <summary className="cursor-pointer text-sm text-text-2">Can&apos;t edit your site? Verify with a DNS record instead</summary>
                    <div className="mt-3 space-y-2 text-sm">
                      <div>Add a <strong>{s.dns.type}</strong> record on <code>{s.dns.host}</code>:</div>
                      <CopyBlock text={s.dns.value} label="DNS value" />
                      <Button variant="secondary" size="sm" disabled={disabled || busy !== null} onClick={() => verify(s.id, "dns")}>
                        {busy === s.id + "dns" && <Loader2 className="animate-spin" />} Check DNS
                      </Button>
                    </div>
                  </details>
                </div>
              </div>
            )}
            {s.status === "verified" && <Notice tone="success">Verified. Published popups show on {s.domain}.</Notice>}
          </CardBody>
        </Card>
      ))}
      {!disabled && (
        <Card>
          <CardHeader title={sites.length ? "Add another website" : "Add your website"} description="Popups only run on domains you add and verify here." />
          <CardBody>
            <form
              className="flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy("add");
                const r = await addSiteAction(slug, url);
                setBusy(null);
                if (!r.ok) return toast.error(r.error);
                setUrl("");
                router.refresh();
              }}
            >
              <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="yourcompany.com" required />
              <Button type="submit" disabled={busy === "add"}>Add</Button>
            </form>
          </CardBody>
        </Card>
      )}
    </div>
  );
}
