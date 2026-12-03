"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { createFromTemplateAction } from "@/server/actions/widgets";

export function NewPageButton({ slug }: { slug: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const r = await createFromTemplateAction(slug, { template: "signup_page", kind: "signup_page" });
        if (!r.ok) {
          setBusy(false);
          return toast.error(r.error);
        }
        router.push(`/app/${slug}/builder/${r.data.id}`);
      }}
    >
      <Plus /> New page
    </Button>
  );
}
