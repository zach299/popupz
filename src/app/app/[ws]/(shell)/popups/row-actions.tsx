"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MoreHorizontal } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { setStatusAction } from "@/server/actions/widgets";

const item = "flex w-full cursor-pointer items-center rounded-md px-2.5 py-1.5 text-sm outline-none data-[highlighted]:bg-surface-2";

export function PopupRowActions({ slug, id, status }: { slug: string; id: string; status: string }) {
  const router = useRouter();
  async function set(s: "paused" | "archived" | "published", msg: string) {
    const r = await setStatusAction(slug, id, s);
    if (!r.ok) return toast.error(r.error);
    toast.success(msg);
    router.refresh();
  }
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button variant="ghost" size="icon" aria-label="Actions"><MoreHorizontal /></Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" className="z-50 min-w-40 rounded-lg border border-border bg-surface p-1 shadow-lg">
          <DropdownMenu.Item asChild className={item}><Link href={`/app/${slug}/builder/${id}`}>Edit</Link></DropdownMenu.Item>
          {status === "published" && <DropdownMenu.Item className={item} onSelect={() => set("paused", "Paused.")}>Pause</DropdownMenu.Item>}
          {status === "paused" && <DropdownMenu.Item className={item} onSelect={() => set("published", "Live again.")}>Resume</DropdownMenu.Item>}
          <DropdownMenu.Item className={`${item} text-danger`} onSelect={() => { if (confirm("Archive this? It stops showing and can't be edited.")) void set("archived", "Archived."); }}>Archive</DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
