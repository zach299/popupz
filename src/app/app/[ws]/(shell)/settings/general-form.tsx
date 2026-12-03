"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form";
import { updateWorkspaceAction } from "@/server/actions/settings";

const ZONES = ["America/New_York", "America/Chicago", "America/Denver", "America/Phoenix", "America/Los_Angeles", "America/Anchorage", "Pacific/Honolulu", "UTC", "Europe/London", "Europe/Berlin"];

type V = { name: string; timezone: string; privacyUrl: string; termsUrl: string; quietStart: string; quietEnd: string };

export function GeneralForm({ slug, initial, disabled }: { slug: string; initial: V; disabled: boolean }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof V) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value });
  return (
    <form
      className="max-w-2xl space-y-6"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const r = await updateWorkspaceAction(slug, v);
        setBusy(false);
        if (!r.ok) return toast.error(r.error);
        toast.success("Saved.");
        router.refresh();
      }}
    >
      <fieldset disabled={disabled} className="space-y-6">
        <Card>
          <CardHeader title="Workspace" />
          <CardBody className="space-y-4">
            <Field label="Company name" hint="Shown to subscribers in consent language and at the start of each text.">
              <Input value={v.name} onChange={set("name")} maxLength={120} required />
            </Field>
            <Field label="Time zone" hint="Used for scheduling and reports.">
              <Select value={v.timezone} onChange={set("timezone")}>
                {[...new Set([v.timezone, ...ZONES])].map((z) => (
                  <option key={z} value={z}>{z.replace(/_/g, " ")}</option>
                ))}
              </Select>
            </Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Legal links" description="Linked from every SMS disclosure. Required before going live." />
          <CardBody className="space-y-4">
            <Field label="Privacy policy URL">
              <Input type="url" value={v.privacyUrl} onChange={set("privacyUrl")} placeholder="https://yourcompany.com/privacy" />
            </Field>
            <Field label="SMS terms URL">
              <Input type="url" value={v.termsUrl} onChange={set("termsUrl")} placeholder="https://yourcompany.com/sms-terms" />
            </Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Sending window" description="Issues are only delivered within this window in each subscriber's local time. Signal never sends before 8am or after 9pm. If a subscriber's time zone is unknown, the window must be open in every US time zone." />
          <CardBody className="grid grid-cols-2 gap-4">
            <Field label="Earliest">
              <Input type="time" min="08:00" max="21:00" value={v.quietStart} onChange={set("quietStart")} />
            </Field>
            <Field label="Latest">
              <Input type="time" min="08:00" max="21:00" value={v.quietEnd} onChange={set("quietEnd")} />
            </Field>
          </CardBody>
        </Card>
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save changes"}</Button>
      </fieldset>
    </form>
  );
}
