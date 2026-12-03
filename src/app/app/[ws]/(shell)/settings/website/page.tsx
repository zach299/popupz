import { requireWorkspace, can } from "@/lib/workspace/access";
import { dnsRecord, installSnippet, listSites } from "@/lib/sites/service";
import { Sites } from "./sites";

export const metadata = { title: "Website" };

export default async function WebsitePage(props: PageProps<"/app/[ws]/settings/website">) {
  const { ws } = await props.params;
  const c = await requireWorkspace(ws);
  const sites = await listSites(c.workspace.id);
  return (
    <Sites
      slug={ws}
      disabled={!can(c.membership, "workspace.manage")}
      sites={sites.map((s) => ({ id: s.id, domain: s.domain, status: s.verification_status, snippet: installSnippet(s), dns: dnsRecord(s), lastSeenAt: s.last_seen_at?.toISOString() ?? null, lastSeenUrl: s.last_seen_url }))}
    />
  );
}
