import { db } from "@/lib/db";
import { requireWorkspace, can } from "@/lib/workspace/access";
import { profileFromRow, type BrandProfileRow } from "@/lib/brand/profile";
import { BrandEditor } from "./editor";

export const metadata = { title: "Brand" };

export default async function BrandPage(props: PageProps<"/app/[ws]/settings/brand">) {
  const { ws } = await props.params;
  const c = await requireWorkspace(ws);
  const [row] = await db()<BrandProfileRow[]>`select * from brand_profiles where workspace_id = ${c.workspace.id}`;
  return <BrandEditor slug={ws} initial={profileFromRow(row)} website={c.workspace.website_url ?? ""} disabled={!can(c.membership, "workspace.manage")} />;
}
