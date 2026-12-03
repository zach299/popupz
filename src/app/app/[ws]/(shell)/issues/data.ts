import "server-only";
import { listSegments } from "@/lib/audience/service";
import { listNewsletters } from "@/lib/workspace/settings";
import { getSender, senderEligible, senderTestOnly } from "@/lib/sms/sender";
import { listTestRecipients } from "@/lib/sms/setup";
import { can, type requireWorkspace } from "@/lib/workspace/access";

/** Everything the issue composer needs besides the issue itself. */
export async function composerContext(c: Awaited<ReturnType<typeof requireWorkspace>>) {
  const [newsletters, segments, sender, testPhones] = await Promise.all([
    listNewsletters(c.workspace.id),
    listSegments(c.workspace.id),
    getSender(c.workspace.id),
    listTestRecipients(c.workspace.id),
  ]);
  return {
    newsletters: newsletters.map((n) => ({ id: n.id, name: n.name, subscribed: n.subscribed })),
    segments: segments.map((s) => ({ id: s.id, name: s.name })),
    sender: sender ? { phone: sender.phone_number, eligible: senderEligible(sender), testOnly: senderTestOnly(sender), mock: sender.provider === "mock", status: sender.registration_status } : null,
    testPhones: testPhones.filter((t) => t.verified).map((t) => t.phone),
    canSend: can(c.membership, "campaigns.send"),
    workspaceName: c.workspace.name,
    sendingPaused: Boolean(c.workspace.sending_paused),
  };
}
export type ComposerContext = Awaited<ReturnType<typeof composerContext>>;
