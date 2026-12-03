import { Suspense } from "react";
import { requireUser } from "@/lib/workspace/access";
import { AcceptInvite } from "./accept";

async function Inner({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const user = await requireUser();
  return <AcceptInvite token={token} email={user.email} />;
}

export default function InvitePage(props: PageProps<"/invite/[token]">) {
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <Suspense fallback={null}>
        <Inner params={props.params} />
      </Suspense>
    </main>
  );
}
