"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox, Field, Hint, Input, Textarea } from "@/components/ui/form";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { formatNumber } from "@/lib/format";
import { saveNewsletterAction } from "@/server/actions/settings";

interface Item {
  id: string;
  name: string;
  description: string | null;
  frequencyLabel: string;
  doubleOptIn: boolean;
  welcomeMessage: string | null;
  confirmationMessage: string | null;
  subscribed: number;
  pending: number;
  isDefault: boolean;
}

const EMPTY: Omit<Item, "id" | "subscribed" | "pending" | "isDefault"> = { name: "", description: "", frequencyLabel: "Up to 4 msgs/month", doubleOptIn: true, welcomeMessage: "", confirmationMessage: "" };

export function Newsletters({ slug, items, max, disabled }: { slug: string; items: Item[]; max: number; disabled: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState<(typeof EMPTY & { id: string | null }) | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="max-w-3xl space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-text-2">Each newsletter is a separate list people opt in to. Your plan includes {max}.</p>
        {!disabled && items.length < max && (
          <Button variant="secondary" onClick={() => setEditing({ ...EMPTY, id: null })}><Plus /> New newsletter</Button>
        )}
      </div>
      {items.map((n) => (
        <Card key={n.id}>
          <CardBody className="flex items-start gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 font-medium">
                {n.name}
                {n.isDefault && <Badge>Default</Badge>}
                {n.doubleOptIn && <Badge tone="info">Double opt-in</Badge>}
              </div>
              <div className="mt-0.5 text-sm text-text-2">{n.frequencyLabel}{n.description ? ` · ${n.description}` : ""}</div>
              <div className="mt-2 text-xs text-text-3">{formatNumber(n.subscribed)} subscribed · {formatNumber(n.pending)} awaiting confirmation</div>
            </div>
            {!disabled && (
              <Button variant="ghost" size="sm" onClick={() => setEditing({ id: n.id, name: n.name, description: n.description ?? "", frequencyLabel: n.frequencyLabel, doubleOptIn: n.doubleOptIn, welcomeMessage: n.welcomeMessage ?? "", confirmationMessage: n.confirmationMessage ?? "" })}>
                Edit
              </Button>
            )}
          </CardBody>
        </Card>
      ))}
      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        {editing && (
          <DialogContent title={editing.id ? "Edit newsletter" : "New newsletter"} wide>
            <form
              className="space-y-4"
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                const r = await saveNewsletterAction(slug, editing.id, {
                  name: editing.name,
                  description: editing.description || null,
                  frequencyLabel: editing.frequencyLabel,
                  doubleOptIn: editing.doubleOptIn,
                  welcomeMessage: editing.welcomeMessage || null,
                  confirmationMessage: editing.confirmationMessage || null,
                });
                setBusy(false);
                if (!r.ok) return toast.error(r.error);
                toast.success("Saved. Popups using this newsletter pick up the new disclosure on their next save.");
                setEditing(null);
                router.refresh();
              }}
            >
              <Field label="Name"><Input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} maxLength={80} required /></Field>
              <Field label="Description"><Input value={editing.description ?? ""} onChange={(e) => setEditing({ ...editing, description: e.target.value })} maxLength={300} placeholder="Weekly benchmarks for B2B marketing leaders" /></Field>
              <Field label="Message frequency" hint='Disclosed at signup. e.g. "Up to 4 msgs/month".'><Input value={editing.frequencyLabel} onChange={(e) => setEditing({ ...editing, frequencyLabel: e.target.value })} maxLength={60} required /></Field>
              <Checkbox checked={editing.doubleOptIn} onChange={(e) => setEditing({ ...editing, doubleOptIn: e.target.checked })} label="Require subscribers to reply Y to confirm (recommended)" />
              {editing.doubleOptIn && (
                <Field label="Confirmation message" hint="Leave blank for the default. Must ask them to reply Y; STOP instructions are added automatically.">
                  <Textarea rows={2} value={editing.confirmationMessage ?? ""} onChange={(e) => setEditing({ ...editing, confirmationMessage: e.target.value })} maxLength={320} />
                </Field>
              )}
              <Field label="Welcome message" hint="Sent once someone is subscribed (after confirming, if required).">
                <Textarea rows={3} value={editing.welcomeMessage ?? ""} onChange={(e) => setEditing({ ...editing, welcomeMessage: e.target.value })} maxLength={480} />
              </Field>
              <Hint>Changes apply to new signups. Existing subscribers keep the consent they gave.</Hint>
              <Button type="submit" disabled={busy} className="w-full">{busy ? "Saving…" : "Save"}</Button>
            </form>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
