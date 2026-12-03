import { Suspense } from "react";
import { redirect } from "next/navigation";
import { requireUser, listWorkspacesForUser } from "@/lib/workspace/access";

async function Resolve() {
  const user = await requireUser();
  const list = await listWorkspacesForUser(user.id);
  const first = list.find((w) => !w.is_demo) ?? list[0];
  redirect(first ? `/app/${first.slug}` : "/onboarding");
  return null;
}

export default function AppIndex() {
  return (
    <Suspense fallback={<div className="p-10 text-sm text-text-3">Loading…</div>}>
      <Resolve />
    </Suspense>
  );
}
