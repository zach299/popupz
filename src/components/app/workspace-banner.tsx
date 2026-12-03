import Link from "next/link";
import type { Workspace } from "@/lib/workspace/access";

export function WorkspaceBanner({ workspace }: { workspace: Workspace }) {
  if (workspace.is_demo) {
    return (
      <div className="border-b border-accent/20 bg-accent-soft px-8 py-2 text-center text-[13px] text-text">
        <strong>Demo workspace.</strong> Everything here is fictional sample data. Messages are simulated and never sent to real phones.
      </div>
    );
  }
  if (workspace.sending_paused) {
    return (
      <div className="border-b border-danger/20 bg-danger-soft px-8 py-2 text-center text-[13px] text-danger">
        <strong>Sending is paused.</strong> {workspace.sending_paused_reason ?? "Contact support to resume."}
      </div>
    );
  }
  if (workspace.billing_status === "past_due") {
    return (
      <div className="border-b border-warning/20 bg-warning-soft px-8 py-2 text-center text-[13px] text-warning">
        <strong>Payment past due.</strong> Sending is paused until billing is resolved.{" "}
        <Link href={`/app/${workspace.slug}/settings/billing`} className="underline">Update billing</Link>
      </div>
    );
  }
  return null;
}
