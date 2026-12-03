import { requireWorkspace, can } from "@/lib/workspace/access";
import { listMembers } from "@/lib/workspace/settings";
import { Team } from "./team";

export const metadata = { title: "Team" };

export default async function TeamPage(props: PageProps<"/app/[ws]/settings/team">) {
  const { ws } = await props.params;
  const c = await requireWorkspace(ws);
  const { members, invites } = await listMembers(c.workspace.id);
  return (
    <Team
      slug={ws}
      me={c.user.id}
      canManage={can(c.membership, "members.manage")}
      members={members.map((m) => ({ id: m.user_id, email: m.email, name: m.name, role: m.role, canSend: m.can_send_campaigns }))}
      invites={invites.map((i) => ({ id: i.id, email: i.email, role: i.role, expiresAt: i.expires_at.toISOString() }))}
    />
  );
}
