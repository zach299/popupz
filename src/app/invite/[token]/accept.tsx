"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Notice } from "@/components/ui/misc";
import { acceptInviteAction } from "@/server/actions/auth";

export function AcceptInvite({ token, email }: { token: string; email: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <Card className="w-full max-w-md">
      <CardBody className="space-y-4 py-6">
        <h1 className="text-xl font-semibold">Join workspace</h1>
        <p className="text-sm text-text-2">You&apos;re signed in as {email}.</p>
        {error && <Notice tone="danger">{error}</Notice>}
        <Button
          disabled={pending}
          onClick={async () => {
            setPending(true);
            const r = await acceptInviteAction(token);
            setPending(false);
            if (r.ok) router.push(`/app/${r.data.slug}`);
            else setError(r.error);
          }}
        >
          Accept invitation
        </Button>
      </CardBody>
    </Card>
  );
}
