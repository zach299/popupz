"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { MoreHorizontal, X } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field, Input } from "@/components/ui/form";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { eraseAction, tagAction, unsubscribeAction, updateSubscriberAction } from "@/server/actions/audience";

const item = "flex w-full cursor-pointer items-center rounded-md px-2.5 py-1.5 text-sm outline-none data-[highlighted]:bg-surface-2";

type Fields = { firstName: string | null; lastName: string | null; company: string | null; jobTitle: string | null };

export function SubscriberActions({ slug, id, smsStatus, canManage, canDelete, initial }: { slug: string; id: string; smsStatus: string; canManage: boolean; canDelete: boolean; initial: Fields }) {
  const router = useRouter();
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState(initial);
  if (!canManage && !canDelete) return null;
  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button variant="secondary" size="sm"><MoreHorizontal /> Actions</Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="end" className="z-50 min-w-52 rounded-lg border border-border bg-surface p-1 shadow-lg">
            {canManage && <DropdownMenu.Item className={item} onSelect={() => setEdit(true)}>Edit details</DropdownMenu.Item>}
            {canManage && (smsStatus === "subscribed" || smsStatus === "pending") && (
              <DropdownMenu.Item
                className={item}
                onSelect={async () => {
                  if (!confirm("Unsubscribe from SMS? Their number is added to your suppression list and they won't receive issues.")) return;
                  const r = await unsubscribeAction(slug, id);
                  if (!r.ok) return toast.error(r.error);
                  toast.success("Unsubscribed from SMS.");
                  router.refresh();
                }}
              >
                Unsubscribe from SMS
              </DropdownMenu.Item>
            )}
            {canDelete && (
              <DropdownMenu.Item
                className={`${item} text-danger`}
                onSelect={async () => {
                  if (!confirm("Erase this person's personal data? Contact details are removed permanently. An anonymized suppression record is kept so they're never texted again.")) return;
                  const r = await eraseAction(slug, id);
                  if (!r.ok) return toast.error(r.error);
                  toast.success("Personal data erased.");
                  router.push(`/app/${slug}/subscribers`);
                }}
              >
                Erase personal data
              </DropdownMenu.Item>
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <Dialog open={edit} onOpenChange={setEdit}>
        <DialogContent title="Edit details" description="Email and phone can't be changed — they identify the consent record.">
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const r = await updateSubscriberAction(slug, id, f);
              if (!r.ok) return toast.error(r.error);
              setEdit(false);
              router.refresh();
            }}
          >
            {(
              [
                ["firstName", "First name"],
                ["lastName", "Last name"],
                ["company", "Company"],
                ["jobTitle", "Job title"],
              ] as const
            ).map(([k, l]) => (
              <Field key={k} label={l}>
                <Input value={f[k] ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value || null })} />
              </Field>
            ))}
            <Button type="submit" className="w-full">Save</Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function Tags({ slug, id, tags, canManage }: { slug: string; id: string; tags: { id: string; name: string }[]; canManage: boolean }) {
  const router = useRouter();
  const [name, setName] = useState("");
  async function run(n: string, remove: boolean) {
    const r = await tagAction(slug, id, n, remove);
    if (!r.ok) return toast.error(r.error);
    setName("");
    router.refresh();
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {tags.length === 0 && <span className="text-sm text-text-2">No tags.</span>}
        {tags.map((t) => (
          <Badge key={t.id}>
            {t.name}
            {canManage && <button type="button" aria-label={`Remove ${t.name}`} onClick={() => run(t.name, true)} className="cursor-pointer"><X className="size-3" /></button>}
          </Badge>
        ))}
      </div>
      {canManage && (
        <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) void run(name.trim(), false); }} className="flex gap-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Add tag" maxLength={60} className="h-8" />
          <Button size="sm" variant="secondary" type="submit">Add</Button>
        </form>
      )}
    </div>
  );
}
