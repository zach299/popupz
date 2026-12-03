import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { publicSignupPage } from "@/lib/signup-pages/service";
import { brand } from "@/lib/config/brand";
import { HostedPage } from "./hosted";

export async function generateMetadata(props: PageProps<"/p/[ws]/[slug]">): Promise<Metadata> {
  const { ws, slug } = await props.params;
  const page = await publicSignupPage(ws, slug);
  return { title: page ? `${page.spec.name} — ${page.workspace_name}` : "Not found", robots: { index: false } };
}

async function Content({ params }: { params: Promise<{ ws: string; slug: string }> }) {
  const { ws, slug } = await params;
  const page = await publicSignupPage(ws, slug);
  if (!page) notFound();
  return <HostedPage widgetId={page.widget_id} versionId={page.version_id} spec={page.spec} />;
}

export default function SignupPage(props: PageProps<"/p/[ws]/[slug]">) {
  return (
    <div className="flex min-h-screen flex-col bg-surface-2">
      <main className="flex flex-1 items-start justify-center px-4 py-10 sm:items-center">
        <Suspense fallback={<div className="h-96 w-full max-w-lg animate-pulse rounded-2xl bg-surface" />}>
          <Content params={props.params} />
        </Suspense>
      </main>
      <footer className="pb-6 text-center text-xs text-text-3">
        Powered by <Link href="/" className="underline">{brand.name}</Link>
      </footer>
    </div>
  );
}
