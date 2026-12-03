"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Hint, Input, Select } from "@/components/ui/form";
import { Notice, Table, Td, Th } from "@/components/ui/misc";
import { Switch } from "@/components/ui/switch";
import { formatDate } from "@/lib/format";
import { inviteAction, revokeInviteAction, updateMemberAction } from "@/server/actions/settings";

interface Member { id: string; email: string; name: string | null; role: string; canSend: boolean }

export function Team({ slug, me, canManage, members, invites }: { slug: string; me: string; canManage: boolean; members: Member[]; invites: { id: string; email: string; role: string; expiresAt: string }[] }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"admin" | "member">("member");
  const [link, setLink] = useState<string | null>(null);

  async function update(id: string, input: { role?: "admin" | "member"; canSend?: boolean; remove?: boolean }) {
    const r = await updateMemberAction(slug, id, input);
    if (!r.ok) return toast.error(r.error);
    router.refresh();
  }

  return (
    <div className="max-w-3xl space-y-6">
      <Card>
        <CardHeader title="Members" description="Admins manage settings, billing and senders. Members draft issues and popups; only people with “Can send” can send issues." />
        <Table>
          <thead>
            <tr><Th>Person</Th><Th>Role</Th><Th>Can send</Th><Th /></tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.id}>
                <Td>
                  <div className="font-medium">{m.name ?? m.email}</div>
                  {m.name && <div className="text-xs text-text-3">{m.email}</div>}
                </Td>
                <Td>
                  {m.role === "owner" || !canManage || m.id === me ? (
                    <Badge>{m.role}</Badge>
                  ) : (
                    <Select value={m.role} onChange={(e) => update(m.id, { role: e.target.value as "admin" | "member" })} className="h-8 w-32">
                      <option value="admin">Admin</option>
                      <option value="member">Member</option>
                    </Select>
                  )}
                </Td>
                <Td>
                  {m.role === "member" ? <Switch checked={m.canSend} disabled={!canManage} onCheckedChange={(v) => update(m.id, { canSend: v })} aria-label="Can send issues" /> : <span className="text-xs text-text-3">Always</span>}
                </Td>
                <Td className="text-right">
                  {canManage && m.role !== "owner" && m.id !== me && (
                    <Button size="sm" variant="ghost" onClick={() => confirm(`Remove ${m.email}?`) && update(m.id, { remove: true })}>Remove</Button>
                  )}
                </Td>
              </tr>
            ))}
            {invites.map((i) => (
              <tr key={i.id}>
                <Td>
                  <div>{i.email}</div>
                  <div className="text-xs text-text-3">Invited · expires {formatDate(i.expiresAt)}</div>
                </Td>
                <Td><Badge>{i.role}</Badge></Td>
                <Td />
                <Td className="text-right">
                  {canManage && (
                    <Button size="sm" variant="ghost" onClick={async () => { const r = await revokeInviteAction(slug, i.id); if (!r.ok) return toast.error(r.error); router.refresh(); }}>Revoke</Button>
                  )}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
      {canManage && (
        <Card>
          <CardHeader title="Invite someone" />
          <CardBody className="space-y-3">
            <form
              className="flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                const r = await inviteAction(slug, email, role);
                if (!r.ok) return toast.error(r.error);
                setLink(r.data.url);
                setEmail("");
                router.refresh();
              }}
            >
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="colleague@company.com" required />
              <Select value={role} onChange={(e) => setRole(e.target.value as "admin" | "member")} className="w-32">
                <option value="member">Member</option>
                <option value="admin">Admin</option>
              </Select>
              <Button type="submit">Invite</Button>
            </form>
            {link && (
              <Notice tone="success" title="Invite link created">
                Share this link with them — it works once and expires in 7 days:
                <div className="mt-2 rounded bg-surface px-2 py-1 font-mono text-xs break-all">{link}</div>
              </Notice>
            )}
            <Hint>Signal doesn&apos;t send invitation emails; copy the link to them yourself.</Hint>
          </CardBody>
        </Card>
      )}
    </div>
  );
}
