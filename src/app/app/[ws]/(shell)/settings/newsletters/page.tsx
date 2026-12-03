import { requireWorkspace, can } from "@/lib/workspace/access";
import { listNewsletters } from "@/lib/workspace/settings";
import { entitlements } from "@/lib/billing/entitlements";
import { PLANS } from "@/lib/billing/plans";
import { Newsletters } from "./newsletters";

export const metadata = { title: "Newsletters" };

export default async function NewslettersPage(props: PageProps<"/app/[ws]/settings/newsletters">) {
  const { ws } = await props.params;
  const c = await requireWorkspace(ws);
  const [list, ent] = await Promise.all([listNewsletters(c.workspace.id), entitlements(c.workspace.id)]);
  return (
    <Newsletters
      slug={ws}
      disabled={!can(c.membership, "workspace.manage")}
      max={PLANS[ent.plan].maxNewsletters}
      items={list.map((n) => ({ id: n.id, name: n.name, description: n.description, frequencyLabel: n.frequency_label, doubleOptIn: n.double_opt_in, welcomeMessage: n.welcome_message, confirmationMessage: n.confirmation_message, subscribed: n.subscribed, pending: n.pending, isDefault: n.is_default }))}
    />
  );
}
