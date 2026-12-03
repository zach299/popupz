"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Hint, Input, Select } from "@/components/ui/form";
import { Notice } from "@/components/ui/misc";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import type { AudienceFilter } from "@/lib/audience/filters";
import { importAction, saveSegmentAction } from "@/server/actions/audience";

export function Filters({ slug, segments, newsletters, filter, canSave }: { slug: string; segments: { id: string; name: string }[]; newsletters: { id: string; name: string }[]; filter: AudienceFilter; canSave: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");

  function set(key: string, value: string) {
    const u = new URLSearchParams(params.toString());
    if (value) u.set(key, value);
    else u.delete(key);
    u.delete("page");
    router.replace(`${pathname}?${u}`);
  }

  const any = Object.keys(filter).length > 0;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          set("q", q.trim());
        }}
      >
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, phone, company" className="w-72" aria-label="Search subscribers" />
      </form>
      <Select value={params.get("sms") ?? ""} onChange={(e) => set("sms", e.target.value)} className="w-44" aria-label="SMS status">
        <option value="">Any SMS status</option>
        <option value="subscribed">Subscribed</option>
        <option value="pending">Awaiting confirmation</option>
        <option value="unsubscribed">Unsubscribed</option>
        <option value="none">No SMS consent</option>
      </Select>
      {newsletters.length > 1 && (
        <Select value={params.get("newsletter") ?? ""} onChange={(e) => set("newsletter", e.target.value)} className="w-48" aria-label="Newsletter">
          <option value="">All newsletters</option>
          {newsletters.map((n) => (
            <option key={n.id} value={n.id}>{n.name}</option>
          ))}
        </Select>
      )}
      <Select value={params.get("segment") ?? ""} onChange={(e) => set("segment", e.target.value)} className="w-48" aria-label="Segment">
        <option value="">No segment</option>
        {segments.map((s) => (
          <option key={s.id} value={s.id}>{s.name}</option>
        ))}
      </Select>
      {any && canSave && !params.get("segment") && (
        <Button
          variant="ghost"
          size="sm"
          onClick={async () => {
            const name = prompt("Name this segment");
            if (!name?.trim()) return;
            const r = await saveSegmentAction(slug, { name: name.trim(), filter });
            if (!r.ok) return toast.error(r.error);
            toast.success("Segment saved. You can send issues to it.");
            set("segment", r.data.id);
          }}
        >
          Save as segment
        </Button>
      )}
      {any && (
        <Button variant="ghost" size="sm" onClick={() => { setQ(""); router.replace(pathname); }}>
          Clear
        </Button>
      )}
    </div>
  );
}

export function ImportButton({ slug }: { slug: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [tag, setTag] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ created: number; updated: number; skipped: number; total: number } | null>(null);
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setResult(null); setFile(null); } }}>
      <DialogTrigger asChild>
        <Button><Upload /> Import</Button>
      </DialogTrigger>
      <DialogContent title="Import contacts" description="Upload a CSV with columns like email, phone, first name, last name, company, job title.">
        {result ? (
          <div className="space-y-4">
            <Notice tone="success" title="Import complete">
              {result.created} added, {result.updated} updated, {result.skipped} skipped of {result.total} rows.
            </Notice>
            <Button className="w-full" onClick={() => setOpen(false)}>Done</Button>
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!file) return;
              if (file.size > 5_000_000) return toast.error("Files are limited to 5 MB.");
              setBusy(true);
              const csv = await file.text();
              const r = await importAction(slug, { fileName: file.name, csv, tagName: tag.trim() || undefined });
              setBusy(false);
              if (!r.ok) return toast.error(r.error);
              setResult(r.data);
              router.refresh();
            }}
          >
            <Notice tone="warning" title="Imported contacts are not subscribed to SMS">
              Signal can&apos;t verify consent collected elsewhere, so imported people won&apos;t receive issues until they opt in themselves — for example through a signup page you send them.
            </Notice>
            <Field label="CSV file">
              <Input type="file" accept=".csv,text/csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required />
            </Field>
            <Field label="Tag (optional)">
              <Input value={tag} onChange={(e) => setTag(e.target.value)} placeholder="2026 conference list" maxLength={60} />
            </Field>
            <Hint>Up to 5 MB. Existing contacts are matched by email or phone and updated without overwriting values with blanks.</Hint>
            <Button type="submit" className="w-full" disabled={!file || busy}>{busy ? "Importing…" : "Import"}</Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
