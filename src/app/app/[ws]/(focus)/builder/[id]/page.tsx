import { db } from "@/lib/db";
import { can, requireWorkspace } from "@/lib/workspace/access";
import { getVersion, getWidget, listVersions } from "@/lib/widget/service";
import { installSnippet, listSites } from "@/lib/sites/service";
import { entitlements } from "@/lib/billing/entitlements";
import { listNewsletters } from "@/lib/workspace/settings";
import { signupPageUrl } from "@/lib/signup-pages/service";
import { Builder } from "./builder";

export const metadata = { title: "Builder" };

export default async function BuilderPage(props: PageProps<"/app/[ws]/builder/[id]">) {
  const { ws, id } = await props.params;
  const c = await requireWorkspace(ws);
  const widget = await getWidget(c.workspace.id, id);
  const draft = await getVersion(c.workspace.id, widget.draft_version_id!);
  const [versions, sites, ent, newsletters, messages, page] = await Promise.all([
    listVersions(c.workspace.id, id),
    listSites(c.workspace.id),
    entitlements(c.workspace.id),
    listNewsletters(c.workspace.id),
    db()<{ id: string; role: "user" | "assistant"; content: string; generation_status: string | null; created_at: Date }[]>`
      select m.id, m.role, m.content, m.generation_status, m.created_at from ai_messages m
      join ai_conversations c on c.id = m.conversation_id
      where c.widget_id = ${id} and c.workspace_id = ${c.workspace.id} order by m.created_at limit 200`,
    db()<{ slug: string }[]>`select slug from signup_pages where widget_id = ${id} and workspace_id = ${c.workspace.id}`.then((r) => r[0] ?? null),
  ]);
  const site = sites[0] ?? null;
  const canPublish = can(c.membership, "widgets.publish");
  return (
    <Builder
      slug={ws}
      widget={{ id: widget.id, name: widget.name, kind: widget.kind, status: widget.status, newsletterId: widget.newsletter_id, activeVersionId: widget.active_version_id, priority: widget.priority }}
      draft={{ id: draft.id, number: draft.version_number, spec: draft.specification_json }}
      versions={versions.map((v) => ({ id: v.id, number: v.version_number, source: v.source, summary: v.summary, createdAt: v.created_at.toISOString(), publishedAt: v.published_at?.toISOString() ?? null }))}
      messages={messages.map((m) => ({ id: m.id, role: m.role, content: m.content, failed: m.generation_status === "failed" }))}
      newsletters={newsletters.map((n) => ({ id: n.id, name: n.name }))}
      site={site ? { domain: site.domain, verified: site.verification_status === "verified", snippet: installSnippet(site) } : null}
      pageUrl={page ? signupPageUrl(ws, page.slug) : null}
      pageSlug={page?.slug ?? null}
      planCanPublish={ent.canPublish}
      canPublish={canPublish}
    />
  );
}
