import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth";
import { listMyBusinesses } from "@/modules/accounts/businesses";
import { demoAccessUntil } from "@/modules/demo/queries";
import { Skeleton } from "@/ui/skeleton";

export const metadata: Metadata = { title: "Workspace · DEALER" };

/**
 * Opens the person's first active business, else a suspended one (which shows why it
 * is closed), else the demos when they were invited to those, else the form to create one.
 */
async function OpenWorkspace(): Promise<never> {
  const user = await requireUser("/w");
  const mine = (await listMyBusinesses(user.id)).filter((item) => !item.demo);
  const first = mine.find((item) => item.status === "active") ?? mine[0];
  if (first) redirect(`/w/${first.slug}`);
  redirect((await demoAccessUntil(user.id)) ? "/demo" : "/w/new");
}

export default function WorkspaceHome() {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <Suspense fallback={<Skeleton className="h-6 w-48" />}>
        <OpenWorkspace />
      </Suspense>
    </main>
  );
}
