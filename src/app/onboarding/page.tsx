import { Suspense } from "react";
import Link from "next/link";
import { requireUser } from "@/lib/workspace/access";
import { Logo } from "@/components/app/logo";
import { CreateWorkspaceForm } from "./form";

export const metadata = { title: "Create your workspace" };

async function Gate() {
  await requireUser();
  return <CreateWorkspaceForm />;
}

export default function OnboardingPage() {
  return (
    <main className="flex min-h-screen flex-col items-center px-4 py-14">
      <Link href="/app"><Logo className="text-lg" /></Link>
      <div className="mt-12 w-full max-w-md">
        <div className="mb-2 text-xs font-medium tracking-wide text-text-3 uppercase">Step 1 of 4</div>
        <h1 className="text-2xl font-semibold tracking-tight">Let&apos;s set up your newsletter</h1>
        <p className="mt-2 text-sm text-text-2">We&apos;ll use your website to match your brand, so your popups look like they belong there.</p>
        <Suspense fallback={null}>
          <Gate />
        </Suspense>
      </div>
    </main>
  );
}
