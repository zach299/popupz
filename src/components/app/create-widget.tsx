"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2, Plus, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/form";
import { streamAi } from "@/components/app/ai-stream";
import { createFromTemplateAction } from "@/server/actions/widgets";

const TEMPLATES: { key: string; label: string; description: string }[] = [
  { key: "newsletter", label: "SMS newsletter signup", description: "Modal with phone + consent. The classic." },
  { key: "two_step", label: "Two-step email + SMS", description: "Email first, then an optional SMS step." },
  { key: "report", label: "Research report", description: "Offer a report, delivered by text." },
  { key: "webinar", label: "Webinar slide-in", description: "Corner slide-in for event reminders." },
  { key: "dinner", label: "Private dinner invitation", description: "Premium invite for an executive event." },
  { key: "announcement_bar", label: "Announcement bar", description: "Slim bar across the top of the page." },
  { key: "inline", label: "Inline embedded form", description: "Sits inside your page content." },
  { key: "floating", label: "Floating button", description: "A tab that opens the form when clicked." },
];

export function CreateWidgetButton({ slug, label = "New popup" }: { slug: string; label?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [stream, setStream] = useState("");

  async function fromTemplate(key: string) {
    setBusy(key);
    const r = await createFromTemplateAction(slug, { template: key });
    if (!r.ok) {
      setBusy(null);
      return toast.error(r.error);
    }
    router.push(`/app/${slug}/builder/${r.data.id}`);
  }

  async function fromAi() {
    setBusy("ai");
    setStream("");
    const r = await streamAi<{ id: string }>(`/api/w/${slug}/widgets/ai`, { prompt }, { onDelta: setStream });
    if (!r.ok) {
      setBusy(null);
      return toast.error(r.error);
    }
    router.push(`/app/${slug}/builder/${r.data.id}`);
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
      <DialogTrigger asChild>
        <Button>
          <Plus /> {label}
        </Button>
      </DialogTrigger>
      <DialogContent title="New popup" description="Describe it, or start from a template. Nothing is shown to visitors until you publish." wide>
        <div className="space-y-3">
          <Textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="An exit-intent modal offering our quarterly benchmark report by text, with a photo on the left" disabled={Boolean(busy)} maxLength={4000} />
          <div className="flex items-center justify-between gap-3">
            <p className="min-w-0 truncate text-xs text-text-3">{busy === "ai" ? stream || "Designing…" : "Uses your brand colors and fonts."}</p>
            <Button variant="accent" disabled={!prompt.trim() || Boolean(busy)} onClick={fromAi}>
              {busy === "ai" ? <Loader2 className="animate-spin" /> : <Sparkles />} Generate
            </Button>
          </div>
        </div>
        <div className="mt-6 mb-2 text-xs font-semibold tracking-wide text-text-3 uppercase">Templates</div>
        <div className="grid gap-2 sm:grid-cols-2">
          {TEMPLATES.map((t) => (
            <button key={t.key} type="button" disabled={Boolean(busy)} onClick={() => fromTemplate(t.key)} className="rounded-lg border border-border p-3 text-left hover:border-border-strong hover:bg-surface-2 disabled:opacity-50 cursor-pointer">
              <div className="flex items-center gap-2 text-sm font-medium">
                {t.label}
                {busy === t.key && <Loader2 className="size-3.5 animate-spin" />}
              </div>
              <div className="mt-0.5 text-xs text-text-2">{t.description}</div>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
