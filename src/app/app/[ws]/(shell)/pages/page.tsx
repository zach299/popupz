import Link from "next/link";
import { FileText, QrCode } from "lucide-react";
import { requireWorkspace } from "@/lib/workspace/access";
import { listSignupPages, signupPageUrl } from "@/lib/signup-pages/service";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Card, CardBody } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatNumber, relativeTime } from "@/lib/format";
import { NewPageButton } from "./new-page";

export const metadata = { title: "Signup pages" };

export default async function SignupPagesPage(props: PageProps<"/app/[ws]/pages">) {
  const { ws } = await props.params;
  const c = await requireWorkspace(ws);
  const pages = await listSignupPages(c.workspace.id);
  return (
    <>
      <PageHeader
        title="Signup pages"
        description="Hosted pages with their own link and QR code — for events, slides, LinkedIn posts and email signatures. No website install needed."
        actions={<NewPageButton slug={ws} />}
      />
      {pages.length === 0 ? (
        <EmptyState icon={<FileText />} title="No signup pages yet" description="Create a page and share its link or print its QR code at your next event." action={<NewPageButton slug={ws} />} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {pages.map((p) => {
            const url = signupPageUrl(ws, p.slug);
            const live = p.status === "published";
            return (
              <Card key={p.widget_id}>
                <CardBody className="flex gap-4">
                  {live ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/api/w/${ws}/signup-pages/${p.widget_id}/qr`} alt={`QR code for ${p.name}`} className="size-24 shrink-0 rounded-md border border-border" />
                  ) : (
                    <div className="flex size-24 shrink-0 items-center justify-center rounded-md border border-dashed border-border text-text-3"><QrCode className="size-6" /></div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <Link href={`/app/${ws}/builder/${p.widget_id}`} className="truncate font-medium hover:underline">{p.name}</Link>
                      <StatusBadge status={p.status} />
                    </div>
                    <div className="mt-1 truncate font-mono text-xs text-text-3">{url.replace(/^https?:\/\//, "")}</div>
                    <div className="mt-2 text-xs text-text-2">
                      {formatNumber(p.views)} views · {formatNumber(p.subscribers)} SMS opt-ins · updated {relativeTime(p.updated_at)}
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button asChild size="sm" variant="secondary"><Link href={`/app/${ws}/builder/${p.widget_id}`}>Edit</Link></Button>
                      {live && <Button asChild size="sm" variant="ghost"><a href={url} target="_blank" rel="noreferrer">Open</a></Button>}
                      {live && <Button asChild size="sm" variant="ghost"><a href={`/api/w/${ws}/signup-pages/${p.widget_id}/qr?format=png`}>Download QR</a></Button>}
                    </div>
                    {!live && <p className="mt-2 text-xs text-text-3">Publish the page to activate its link and QR code.</p>}
                  </div>
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
