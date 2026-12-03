import { requireWorkspace } from "@/lib/workspace/access";
import { composerContext } from "../data";
import { Composer } from "../composer";

export const metadata = { title: "New issue" };

export default async function NewIssuePage(props: PageProps<"/app/[ws]/issues/new">) {
  const { ws } = await props.params;
  const c = await requireWorkspace(ws);
  const context = await composerContext(c);
  return <Composer slug={ws} context={context} issue={null} />;
}
