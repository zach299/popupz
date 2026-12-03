import { db } from "@/lib/db";
import { requireWorkspace } from "@/lib/workspace/access";
import { profileFromRow, type BrandProfileRow } from "@/lib/brand/profile";
import { getNewsletter } from "@/lib/workspace/service";
import { Wizard } from "./wizard";

export const metadata = { title: "Welcome" };

export default async function WelcomePage(props: PageProps<"/app/[ws]/welcome">) {
  const { ws } = await props.params;
  const c = await requireWorkspace(ws);
  const [row] = await db()<BrandProfileRow[]>`select * from brand_profiles where workspace_id = ${c.workspace.id}`;
  const nl = await getNewsletter(c.workspace.id);
  return (
    <Wizard
      slug={ws}
      workspaceName={c.workspace.name}
      website={c.workspace.website_url}
      brand={profileFromRow(row)}
      brandSource={row?.source ?? "default"}
      newsletter={nl ? { id: nl.id, name: nl.name, description: nl.description, frequencyLabel: nl.frequency_label, doubleOptIn: nl.double_opt_in, welcomeMessage: nl.welcome_message, confirmationMessage: nl.confirmation_message } : null}
    />
  );
}
