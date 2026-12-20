import type { Metadata } from "next";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth";
import { signOut } from "@/modules/accounts/auth-actions";
import { Button } from "@/ui/button";
import { Card, CardBody } from "@/ui/card";
import { Skeleton } from "@/ui/skeleton";

export const metadata: Metadata = { title: "Workspace · DEALER" };

// Ticket 5 replaces this with "Create your business" and ticket 6 with the workspace.
async function SignedIn() {
  const user = await requireUser("/w");
  return (
    <CardBody className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-title-sm font-semibold">You are signed in</h1>
        <p className="text-body break-all text-text-secondary">{user.email}</p>
      </div>
      <form action={signOut}>
        <Button type="submit" variant="secondary" className="w-full">
          Sign out
        </Button>
      </form>
    </CardBody>
  );
}

export default function WorkspaceHome() {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <Card className="w-full max-w-sm">
        <Suspense
          fallback={
            <CardBody className="flex flex-col gap-3">
              <Skeleton className="h-6 w-40" />
              <Skeleton className="h-5 w-56" />
              <Skeleton className="h-10 w-full" />
            </CardBody>
          }
        >
          <SignedIn />
        </Suspense>
      </Card>
    </main>
  );
}
