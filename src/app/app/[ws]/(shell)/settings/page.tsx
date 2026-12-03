import { requireWorkspace, can } from "@/lib/workspace/access";
import { effectiveQuietHours } from "@/lib/sms/quiet-hours";
import { GeneralForm } from "./general-form";

export const metadata = { title: "Settings" };

export default async function GeneralSettings(props: PageProps<"/app/[ws]/settings">) {
  const { ws } = await props.params;
  const c = await requireWorkspace(ws);
  const s = c.workspace.settings as { privacyUrl?: string | null; termsUrl?: string | null; quietHours?: { allowedStart?: string; allowedEnd?: string } };
  const q = effectiveQuietHours(s.quietHours);
  return (
    <GeneralForm
      slug={ws}
      disabled={!can(c.membership, "workspace.manage")}
      initial={{ name: c.workspace.name, timezone: c.workspace.timezone, privacyUrl: s.privacyUrl ?? "", termsUrl: s.termsUrl ?? "", quietStart: q.allowedStart, quietEnd: q.allowedEnd }}
    />
  );
}
