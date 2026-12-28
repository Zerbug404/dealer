import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { getMyProfile } from "@/modules/accounts/businesses";
import { countNewRegistrations } from "@/modules/admin/beta-queries";
import { countWaitingStores } from "@/modules/admin/queries";
import { Skeleton } from "@/ui/skeleton";
import { loadAdmin, loadAdminLevel, orNotFound } from "./admin";
import { AdminShell } from "./admin-shell";

// Platform admin (docs/specs/M6-launch.md, ticket 4; decision 0013).

export const metadata: Metadata = { robots: { index: false, follow: false } };

async function Frame({ children }: { children: React.ReactNode }) {
  const session = await loadAdmin();
  const level = await loadAdminLevel();
  const [profile, waitingStores, newRegistrations] = await Promise.all([
    getMyProfile(session.id),
    orNotFound(countWaitingStores(session)),
    orNotFound(countNewRegistrations(session)),
  ]);
  return (
    <AdminShell
      user={{
        name: profile?.name || session.email,
        email: profile?.email ?? session.email,
        avatarUrl: profile?.avatarUrl ?? null,
      }}
      level={level}
      waitingStores={waitingStores}
      newRegistrations={newRegistrations}
    >
      {children}
    </AdminShell>
  );
}

/** Says nothing about the page until the person is known to be an admin. */
function FrameSkeleton() {
  return (
    <div className="flex flex-1 flex-col" role="status" aria-busy="true" aria-label="Loading">
      <div className="mx-auto flex w-full max-w-content flex-col gap-3 px-4 py-6 lg:px-6 lg:py-8">
        <Skeleton className="h-9 w-72 max-w-full" />
        <Skeleton className="h-5 w-56" />
      </div>
    </div>
  );
}

/** Lets page titles wait for the admin check (see adminTitle). */
async function PerRequest() {
  await connection();
  return null;
}

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <>
      <Suspense fallback={null}>
        <PerRequest />
      </Suspense>
      <Suspense fallback={<FrameSkeleton />}>
        <Frame>{children}</Frame>
      </Suspense>
    </>
  );
}
