"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { createWorkspaceAction } from "@/server/actions/auth";

export function CreateWorkspaceForm() {
  const router = useRouter();
  const [error, setError] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  return (
    <form
      className="mt-8 space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        setPending(true);
        const r = await createWorkspaceAction({ name: String(f.get("name")), website: String(f.get("website")), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
        if (r.ok) router.push(`/app/${r.data.slug}/welcome`);
        else {
          setError(r.fieldErrors ?? { name: r.error });
          setPending(false);
        }
      }}
    >
      <Field label="Company name" htmlFor="name" error={error.name}>
        <Input id="name" name="name" required placeholder="Northwind Analytics" autoFocus />
      </Field>
      <Field label="Website" htmlFor="website" hint="Where your popups will run. You can add more later." error={error.website}>
        <Input id="website" name="website" placeholder="northwind.com" />
      </Field>
      <Button className="w-full" size="lg" disabled={pending}>{pending ? "Creating…" : "Continue"}</Button>
    </form>
  );
}
